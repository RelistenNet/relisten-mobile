import Foundation
import MediaPlayer

// Remote mode: while a Sonos room plays the listener's queue, JavaScript calls
// `setRemoteOutput` with the room's state. The lock screen shows the room as
// the app's own, every system command goes to JavaScript, and silence keeps
// the app running so JavaScript can follow the room. Decisions live in
// `RemoteOutputMode` and `NativeRemoteControlForwardingPolicy`; this file
// performs them. Everything here runs on backendQueue.

/// How long after remote mode ends the session stays active for the phone's
/// own stream. Moving playback to the phone ends remote mode and starts local
/// playback right after; deactivating between the two would let another
/// app's audio resume for a moment.
private let remoteOutputHandoffWindow: TimeInterval = 2

extension GaplessMP3PlayerBackend {
    func setRemoteOutputOnQueue(_ state: RemoteOutputState?) {
        guard !teardownRequested.get() else { return }
        guard let state else {
            endRemoteOutputOnQueue()
            return
        }

        if remoteOutput == nil {
            beginRemoteOutputOnQueue(state)
        }
        confirmRemoteOutputOnQueue(state)
    }

    /// Returns nil outside remote mode, leaving the command to the native handlers.
    func handleRemoteOutputCommandOnQueue(_ command: NativeRemoteCommand) -> MPRemoteCommandHandlerStatus? {
        guard let context = remoteOutput?.commandContext else { return nil }

        guard let event = NativeRemoteControlForwardingPolicy.route(command, to: context) else {
            backendCommandLog.notice(
                "rejected",
                "remote output command",
                playbackLogField("command", String(describing: command)),
                playbackLogIntegerField("gen", context.generation)
            )
            return .commandFailed
        }

        switch event.command {
        case .play:
            let now = ProcessInfo.processInfo.systemUptime
            updateKeepAliveOnQueue("playCommand") { $0.keepAlive.playCommandReceived(now: now) }
        case .pause:
            updateKeepAliveOnQueue("pauseCommand") { mode in
                mode.keepAlive.pauseCommandReceived()
                return .none
            }
        default:
            break
        }
        showExpectedRemoteOutputStateOnQueue(after: event.command)
        emitRemoteOutputCommand(event)
        backendCommandLog.notice(
            "forwarded",
            "remote output command",
            playbackLogField("method", event.command.method),
            playbackLogField("pos", event.command.positionSeconds.map { String(format: "%.3f", $0) }),
            playbackLogBoolField("shownPlaying", context.displayedPlaying),
            playbackLogIntegerField("gen", event.generation)
        )
        return .success
    }

    func handleRemoteOutputInterruptionOnQueue(_ event: AudioInterruptionEvent) {
        guard remoteOutput != nil else { return }

        switch event.type {
        case .began:
            updateKeepAliveOnQueue("interruptionBegan") { $0.keepAlive.interruptionBegan() }
        case .ended:
            let shouldResume = event.options.contains(.shouldResume)
            updateKeepAliveOnQueue("interruptionEnded") { $0.keepAlive.interruptionEnded(shouldResume: shouldResume) }
        @unknown default:
            return
        }
    }

    func handleRemoteOutputRouteChangeOnQueue() {
        guard remoteOutput != nil else { return }

        let blocksKeepAlive = AudioSessionController.currentRouteBlocksRemoteOutputKeepAlive()
        updateKeepAliveOnQueue("routeChange") { $0.keepAlive.routeChanged(blocksKeepAlive: blocksKeepAlive) }
    }

    /// The silence engine stopped and couldn't restart (see `RemoteOutputSilence`).
    func handleRemoteOutputSilenceLostOnQueue() {
        guard remoteOutput?.keepAlive.isRunning == true else { return }

        keepAliveFailedOnQueue("silenceLost", error: nil)
    }

    func handleRemoteOutputMediaServicesResetOnQueue() {
        guard remoteOutput != nil else { return }

        // The local reset path reinstalls handlers only around a current
        // track; the room's commands need them either way.
        hasInstalledAudioSessionHandlers = false
        installAudioSessionHandlersIfNeededOnQueue()
        guard remoteOutput?.keepAlive.isRunning == true else { return }

        // The old engine is unusable after a reset; silence restarts on a new one.
        remoteOutputSilence.stop()
        startKeepAliveOnQueue("mediaServicesReset")
    }

    // MARK: Entering and leaving remote mode

    private func beginRemoteOutputOnQueue(_ state: RemoteOutputState) {
        // Commands and session observers must exist even if the phone never
        // played locally in this launch.
        installAudioSessionHandlersIfNeededOnQueue()
        // A room taking over again within the handoff window keeps the session.
        remoteOutputSessionReleaseID &+= 1
        let routeBlocksKeepAlive = AudioSessionController.currentRouteBlocksRemoteOutputKeepAlive()
        // From here local presentation stops writing Now Playing
        // (`applyPresentationAndEmit`), and the room's first write supersedes
        // any local write still queued in the writer's revision gate.
        remoteOutput = RemoteOutputMode(confirmed: state, routeBlocksKeepAlive: routeBlocksKeepAlive)

        backendStateLog.notice(
            "entered",
            "remote mode",
            playbackLogBoolField("routeBlocksKeepAlive", routeBlocksKeepAlive),
            playbackLogIntegerField("gen", state.generation)
        )
    }

    private func endRemoteOutputOnQueue() {
        guard let mode = remoteOutput else { return }

        remoteOutput = nil
        remoteOutputSilence.stop()
        // Clear explicitly: a stopped local player usually clears too, but a
        // frozen local decision (after an interruption) writes nothing and
        // would leave the room's tile behind.
        presentationCoordinator.nowPlayingWriter.apply(nil)
        // If JavaScript already started the phone's stream, it takes the lock screen now.
        applyPresentationAndEmit(previous: snapshotStore.get())

        backendStateLog.notice(
            "ended",
            "remote mode",
            playbackLogBoolField("keepAliveRunning", mode.keepAlive.isRunning),
            playbackLogIntegerField("gen", mode.presentation.confirmed.generation)
        )

        if mode.keepAlive.isRunning {
            releaseSessionAfterHandoffWindowOnQueue()
        }
    }

    /// Deactivates the session unless the phone's own stream was requested
    /// within the handoff window, or a room took over again.
    private func releaseSessionAfterHandoffWindowOnQueue() {
        remoteOutputSessionReleaseID &+= 1
        let releaseID = remoteOutputSessionReleaseID
        backendQueue.asyncAfter(deadline: .now() + remoteOutputHandoffWindow) { [weak self] in
            guard let self, releaseID == self.remoteOutputSessionReleaseID, self.remoteOutput == nil else { return }
            self.deactivateSessionForRemoteOutputOnQueue("remoteModeEnded")
        }
    }

    // MARK: Room state and the lock screen

    private func confirmRemoteOutputOnQueue(_ state: RemoteOutputState) {
        let now = ProcessInfo.processInfo.systemUptime
        updateKeepAliveOnQueue("state") { $0.confirm(state, nowUptime: now) }

        backendStateLog.debug(
            "confirmed",
            "remote output state",
            playbackLogBoolField("playing", state.playing),
            playbackLogField("elapsed", state.elapsedSeconds.map { String(format: "%.3f", $0) }),
            playbackLogIntegerField("gen", state.generation)
        )
    }

    /// Writes what the command should produce before the handler returns, so
    /// Control Center flips at once, and restores the confirmed state if
    /// JavaScript sends nothing within `RemoteOutputPresentation.confirmationTimeout`.
    private func showExpectedRemoteOutputStateOnQueue(after command: RemoteOutputCommand) {
        let now = ProcessInfo.processInfo.systemUptime
        guard let deadline = remoteOutput?.presentation.expect(command, nowMs: currentWallClockMs(), nowUptime: now) else { return }

        writeRemoteOutputNowPlayingOnQueue()
        // The margin keeps the timer from landing a hair before the deadline it checks.
        backendQueue.asyncAfter(deadline: .now() + (deadline - now) + 0.05) { [weak self] in
            self?.restoreUnconfirmedRemoteOutputOnQueue()
        }
    }

    private func restoreUnconfirmedRemoteOutputOnQueue() {
        let now = ProcessInfo.processInfo.systemUptime
        guard remoteOutput?.presentation.restoreIfUnconfirmed(nowUptime: now) == true else { return }

        backendStateLog.notice(
            "restored",
            "confirmed remote output state, command unconfirmed",
            playbackLogIntegerField("gen", remoteOutput?.presentation.confirmed.generation ?? -1)
        )
        updateKeepAliveOnQueue("commandUnconfirmed") { mode in
            mode.keepAlive.commandUnconfirmed()
            return .none
        }
    }

    private func writeRemoteOutputNowPlayingOnQueue() {
        guard let mode = remoteOutput else { return }
        let writer = presentationCoordinator.nowPlayingWriter
        guard mode.keepAlive.showsNowPlaying else {
            writer.apply(nil)
            return
        }

        let state = mode.presentation.confirmed
        let playhead = mode.presentation.playhead
        // Elapsed is advanced to this moment; with the rate, iOS extrapolates
        // from here, and the writer's elapsed policy skips redundant writes.
        writer.apply(
            PlaybackPresentationController.Snapshot(
                title: state.title,
                artist: state.artist,
                album: state.albumTitle,
                duration: state.durationSeconds,
                elapsed: playhead.elapsed(atMs: currentWallClockMs(), durationSeconds: state.durationSeconds),
                rate: playhead.playing ? 1 : 0,
                artworkURL: state.albumArt.flatMap(URL.init(string:))
            )
        )
    }

    // MARK: Keep-alive

    // Remote mode's three timers never need cancelling. The command restore
    // and pause-hold timers re-check their deadline, which a newer command or
    // state moves or clears; the end-of-remote-mode release checks
    // `remoteOutputSessionReleaseID`, which a new takeover bumps.

    /// Applies one remote-mode event, performs the keep-alive action it
    /// decides, and rewrites Now Playing, since the event can change the room
    /// shown or whether the tile shows. The writer skips unchanged writes.
    private func updateKeepAliveOnQueue(
        _ reason: String,
        _ event: (inout RemoteOutputMode) -> RemoteOutputKeepAliveAction
    ) {
        guard var mode = remoteOutput else { return }
        let previousDeadline = mode.keepAlive.releaseDeadline
        let action = event(&mode)
        remoteOutput = mode

        switch action {
        case .none:
            break
        case .start:
            startKeepAliveOnQueue(reason)
        case .stop:
            remoteOutputSilence.stop()
            deactivateSessionForRemoteOutputOnQueue(reason)
        }

        syncSilenceRenderingOnQueue(reason)
        schedulePauseHoldEndIfMovedOnQueue(from: previousDeadline)
        writeRemoteOutputNowPlayingOnQueue()
    }

    /// Renders silence only while the room plays or a Play is on its way.
    /// During a paused room's hold the engine pauses with the session still
    /// active, so Control Center shows the room paused and a resume restarts
    /// the engine without a new activation.
    private func syncSilenceRenderingOnQueue(_ reason: String) {
        guard let keepAlive = remoteOutput?.keepAlive, keepAlive.isRunning else { return }
        guard keepAlive.rendersSilence else {
            remoteOutputSilence.pause()
            return
        }

        do {
            try remoteOutputSilence.start()
        } catch {
            deactivateSessionForRemoteOutputOnQueue(reason)
            keepAliveFailedOnQueue(reason, error: error)
        }
    }

    private func schedulePauseHoldEndIfMovedOnQueue(from previousDeadline: TimeInterval?) {
        guard let deadline = remoteOutput?.keepAlive.releaseDeadline, deadline != previousDeadline else { return }

        let delay = deadline - ProcessInfo.processInfo.systemUptime + 0.05
        backendQueue.asyncAfter(deadline: .now() + delay) { [weak self] in
            let now = ProcessInfo.processInfo.systemUptime
            self?.updateKeepAliveOnQueue("pauseHoldEnded") { $0.keepAlive.releaseDeadlinePassed(now: now) }
        }
    }

    /// iOS activates the session only in the foreground or while the app
    /// handles a remote command. A refusal hides the tile until a later start
    /// succeeds; the next playing state or Play command tries again.
    private func startKeepAliveOnQueue(_ reason: String) {
        do {
            try prepareAudioSessionOnQueue(shouldActivate: true)
        } catch {
            keepAliveFailedOnQueue(reason, error: error)
            return
        }

        do {
            try remoteOutputSilence.start()
        } catch {
            // Nothing renders into the session just activated; release it so
            // other apps' audio can resume.
            deactivateSessionForRemoteOutputOnQueue(reason)
            keepAliveFailedOnQueue(reason, error: error)
            return
        }

        remoteOutput?.keepAlive.startSucceeded()
        backendStateLog.notice(
            "started",
            "remote output keep-alive",
            playbackLogField("reason", reason),
            playbackLogIntegerField("gen", remoteOutput?.presentation.confirmed.generation ?? -1)
        )
    }

    /// The keep-alive couldn't start, or stopped and couldn't restart. The app
    /// is about to be suspended and can't follow the room, so the tile hides
    /// (`RemoteOutputKeepAlive.showsNowPlaying`) until a later start succeeds.
    private func keepAliveFailedOnQueue(_ reason: String, error: Error?) {
        remoteOutputSilence.stop()
        remoteOutput?.keepAlive.startFailed()
        backendErrorLog.warn(
            "failed",
            "remote output keep-alive",
            playbackLogField("reason", reason),
            playbackLogIntegerField("gen", remoteOutput?.presentation.confirmed.generation ?? -1),
            playbackLogErrorField(error.map { String(describing: $0) } ?? "none")
        )
        writeRemoteOutputNowPlayingOnQueue()
    }

    /// Never deactivates under the phone's own stream: that would fail while
    /// its engine renders, and the stream owns the session from then on.
    private func deactivateSessionForRemoteOutputOnQueue(_ reason: String) {
        let snapshot = snapshotStore.get()
        guard snapshot.desiredTransport == .stopped, snapshot.currentState == .Stopped else {
            backendStateLog.notice(
                "kept",
                "audio session for local playback",
                playbackLogField("reason", reason),
                playbackLogField("desired", snapshot.desiredTransport.rawValue)
            )
            return
        }

        do {
            try audioSessionController.deactivatePlaybackSession()
            backendStateLog.notice(
                "deactivated",
                "audio session after remote output keep-alive",
                playbackLogField("reason", reason)
            )
        } catch {
            backendErrorLog.warn(
                "failed",
                "audio session deactivation after remote output keep-alive",
                playbackLogField("reason", reason),
                playbackLogErrorField(String(describing: error))
            )
        }
    }

    private func currentWallClockMs() -> Double {
        Date().timeIntervalSince1970 * 1000
    }
}
