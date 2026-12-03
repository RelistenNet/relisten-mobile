import Foundation

extension GaplessMP3PlayerBackend {
    @discardableResult
    func applyPresentationAndEmit(
        previous: GaplessBackendSnapshot,
        freezeAfterUpdate: Bool = false,
        forceStateEmission: Bool = false
    ) -> GaplessBackendSnapshot {
        // Presentation is the only place that translates native renderer facts
        // into both JS state and Media Center state. Keeping delegate emission
        // adjacent to that write makes the two surfaces easier to reason about.
        let current = presentationCoordinator.apply(
            snapshotStore: snapshotStore,
            freezeAfterUpdate: freezeAfterUpdate,
            writesNowPlaying: remoteOutput == nil
        )
        emitStateIfNeeded(
            previous: previous.currentState,
            current: current.currentState,
            force: forceStateEmission
        )
        emitProgressIfNeeded(previous: previous, current: current)
        emitDownloadProgressIfNeeded(previous: previous, current: current)
        let playbackChanged =
            previous.currentStreamable?.identifier != current.currentStreamable?.identifier ||
            previous.elapsed != current.elapsed ||
            previous.currentDuration != current.currentDuration ||
            previous.currentState != current.currentState
        let forceSnapshot = freezeAfterUpdate || forceStateEmission
        if playbackChanged || forceSnapshot {
            let checkpoint = forceSnapshot || current.currentState == .Paused || current.currentState == .Stopped
            emitPlaybackSnapshot(current, checkpoint: checkpoint)
        }
        return current
    }

    /// Capture current state and timing together on backendQueue before bridge delivery.
    /// Stopping emits nil identity with Stopped, never a replay of the preceding Playing state.
    func emitPlaybackSnapshot(_ snapshot: GaplessBackendSnapshot, checkpoint: Bool) {
        // Preparing metadata is not confirmation that the renderer selected the requested track.
        guard !snapshot.isPreparingCurrentTrack || snapshot.elapsed != nil else {
            return
        }
        playbackSnapshotSequence += 1
        let observation = PlaybackSnapshot(
            sessionId: backendInstanceID,
            sequence: playbackSnapshotSequence,
            identifier: snapshot.currentStreamable?.identifier,
            sourceTrackUuid: snapshot.currentStreamable?.cacheKey,
            elapsed: snapshot.elapsed.flatMap { $0.isFinite ? max(0, $0) : nil },
            duration: snapshot.currentDuration.flatMap { $0.isFinite && $0 > 0 ? $0 : nil },
            playbackState: snapshot.currentState.rawValue,
            checkpoint: checkpoint
        )
        delegateQueue.async {
            self.delegate?.playbackSnapshot(observation)
        }
    }

    func emitRemoteControl(_ method: String) {
        // Keep the policy centralized: next/prev still go to JS, but native-owned
        // play/pause commands stop here after the MPRemoteCommandCenter handler
        // has already updated the player.
        guard NativeRemoteControlForwardingPolicy.shouldForwardToJavaScript(method) else {
            return
        }
        delegateQueue.async {
            self.delegate?.remoteControl(method: method, generation: nil, positionSeconds: nil)
        }
    }

    /// Remote mode's commands are already routed by `NativeRemoteControlForwardingPolicy`;
    /// every one goes to JavaScript, play and pause included.
    func emitRemoteOutputCommand(_ event: RemoteOutputCommandEvent) {
        delegateQueue.async {
            self.delegate?.remoteControl(
                method: event.command.method,
                generation: event.generation,
                positionSeconds: event.command.positionSeconds
            )
        }
    }

    func emitError(_ error: Error, for streamable: RelistenGaplessStreamable) {
        guard let translated = translateError(error) else { return }
        backendErrorLog.error(
            "failed",
            "playback",
            playbackLogField("src", streamable.identifier),
            playbackLogField("sess", snapshotStore.get().currentSessionID),
            playbackLogIntegerField("gen", snapshotStore.get().generation),
            playbackLogErrorField(translated.description ?? translated.message)
        )
        delegateQueue.async {
            self.delegate?.errorStartingStream(error: translated, forStreamable: streamable)
        }
    }

    private func emitStateIfNeeded(previous: PlaybackState, current: PlaybackState, force: Bool) {
        guard force || previous != current else { return }
        delegateQueue.async {
            self.delegate?.playbackStateChanged(newPlaybackState: current)
        }
    }

    private func emitProgressIfNeeded(previous: GaplessBackendSnapshot, current: GaplessBackendSnapshot) {
        guard previous.elapsed != current.elapsed || previous.currentDuration != current.currentDuration else { return }
        delegateQueue.async {
            self.delegate?.playbackProgressChanged(elapsed: current.elapsed, duration: current.currentDuration)
        }
    }

    private func emitDownloadProgressIfNeeded(previous: GaplessBackendSnapshot, current: GaplessBackendSnapshot) {
        guard previous.activeTrackDownloadedBytes != current.activeTrackDownloadedBytes ||
                previous.activeTrackTotalBytes != current.activeTrackTotalBytes else { return }
        guard let downloadedBytes = current.activeTrackDownloadedBytes,
              let totalBytes = current.activeTrackTotalBytes else { return }
        delegateQueue.async {
            self.delegate?.downloadProgressChanged(
                forActiveTrack: true,
                downloadedBytes: downloadedBytes,
                totalBytes: totalBytes
            )
        }
    }

    private func translateError(_ error: Error) -> PlaybackStreamError? {
        guard let failure = GaplessPlaybackFailure.make(from: error) else { return nil }
        return PlaybackStreamError(
            kind: PlaybackErrorKind(rawValue: failure.kind.rawValue) ?? .unknown,
            message: failure.message,
            description: failure.description,
            isRetryable: failure.isRetryable,
            platform: "ios",
            platformCode: failure.platformCode,
            platformName: failure.platformName,
            httpStatus: failure.httpStatus
        )
    }
}
