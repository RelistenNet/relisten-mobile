import Foundation

enum RemoteOutputKeepAliveAction: Equatable {
    case none
    /// Activate the audio session and start rendering silence.
    case start
    /// Stop rendering silence and deactivate the audio session.
    case stop
}

/// Decides when the phone plays silence to keep the app running while the
/// room plays (the keep-alive), and whether the lock screen shows the room.
///
/// Each event returns the action for the caller to perform. `.stop` is
/// final when returned. `.start` is only an attempt: iOS lets the audio
/// session activate only in the foreground or while the app handles a remote
/// command, so the caller reports the result with `startSucceeded` or
/// `startFailed`.
struct RemoteOutputKeepAlive: Equatable {
    /// How long the audio session stays active after the room pauses, so a
    /// quick resume doesn't need a fresh activation that iOS might refuse in
    /// the background. Silence pauses for the hold (`rendersSilence`).
    static let pauseHold: TimeInterval = 60

    /// Set by `startSucceeded`; cleared when an event returns `.stop` or the
    /// engine dies (`startFailed`).
    private(set) var isRunning = false
    /// Uptime at which a paused room's keep-alive ends.
    private(set) var releaseDeadline: TimeInterval?
    /// AirPlay or CarPlay: silence would take over the TV's or the car's audio.
    private(set) var blockedByRoute: Bool
    /// Another app took the audio session. The room keeps playing, but the
    /// lock screen belongs to that app until the listener acts on the room
    /// from this phone (`playCommandReceived`) or a new room takes over.
    private(set) var yieldedToOtherAudio = false
    private(set) var lastStartFailed = false
    private var roomPlaying = false
    /// A Play or Pause was sent and the room hasn't confirmed a state since.
    /// Silence follows the command at once, as the lock screen does.
    private var awaitingPlay = false
    private var awaitingPause = false
    /// Shares local playback's interruption rules: repeated began
    /// notifications are one interruption, and only `shouldResume` restarts.
    private var interruption = PlaybackInterruptionRecovery()

    init(blockedByRoute: Bool) {
        self.blockedByRoute = blockedByRoute
    }

    /// Whether the lock screen shows the room. After the pause hold ends the
    /// paused tile stays, because its Play restarts the keep-alive. A refused
    /// or lost activation hides it: the app is about to be suspended and can't
    /// follow the room, so the tile would go stale.
    var showsNowPlaying: Bool {
        !blockedByRoute && !yieldedToOtherAudio && !lastStartFailed
    }

    /// Whether the running keep-alive should render silence now, or pause it
    /// with the session still active. iOS shows an app whose audio is running
    /// as playing, whatever rate Now Playing reports, so silence during a
    /// paused room's hold flipped Control Center's button back to Pause.
    var rendersSilence: Bool {
        isRunning && !awaitingPause && (roomPlaying || awaitingPlay)
    }

    /// A room state never ends a yield: the room may have been started from
    /// another controller while the other app still plays on this phone.
    mutating func roomStateConfirmed(playing: Bool, now: TimeInterval) -> RemoteOutputKeepAliveAction {
        roomPlaying = playing
        awaitingPlay = false
        awaitingPause = false

        guard playing else {
            if isRunning, releaseDeadline == nil {
                releaseDeadline = now + Self.pauseHold
            }
            return .none
        }

        releaseDeadline = nil
        return startIfAllowed()
    }

    /// A new room took over without remote mode ending in between.
    mutating func roomTookOver() {
        yieldedToOtherAudio = false
    }

    /// A lock-screen Play. It may arrive after the hold ended; handling the
    /// command is one of the moments iOS allows activation, so start now.
    /// Until the room confirms it plays, the start is held like a pause, so a
    /// Play JavaScript drops can't leave silence running.
    mutating func playCommandReceived(now: TimeInterval) -> RemoteOutputKeepAliveAction {
        yieldedToOtherAudio = false
        awaitingPlay = true
        awaitingPause = false
        releaseDeadline = roomPlaying ? nil : now + Self.pauseHold
        return startIfAllowed()
    }

    /// A lock-screen Pause. The keep-alive keeps running, but silence pauses
    /// until the room confirms a state, so the lock screen doesn't snap back
    /// to Pause while the command is on its way.
    mutating func pauseCommandReceived() {
        awaitingPlay = false
        awaitingPause = true
    }

    /// The room didn't confirm a Play or Pause in time; follow its last state.
    mutating func commandUnconfirmed() {
        awaitingPlay = false
        awaitingPause = false
    }

    mutating func releaseDeadlinePassed(now: TimeInterval) -> RemoteOutputKeepAliveAction {
        guard let releaseDeadline, now >= releaseDeadline else { return .none }
        self.releaseDeadline = nil
        return stopIfRunning()
    }

    mutating func routeChanged(blocksKeepAlive: Bool) -> RemoteOutputKeepAliveAction {
        blockedByRoute = blocksKeepAlive
        if blocksKeepAlive {
            releaseDeadline = nil
            return stopIfRunning()
        }
        return roomPlaying ? startIfAllowed() : .none
    }

    mutating func interruptionBegan() -> RemoteOutputKeepAliveAction {
        // A start refused before the interruption counts as wanted: the room
        // plays, and shouldResume is a moment iOS allows activation.
        let wantsKeepAlive = isRunning || (lastStartFailed && roomPlaying)
        guard interruption.began(wantsPlayback: wantsKeepAlive) == .pause else { return .none }

        releaseDeadline = nil
        return stopIfRunning()
    }

    /// Without shouldResume another app has the session, so Relisten yields
    /// the lock screen. A room paused meanwhile does neither, as local
    /// playback paused during an interruption doesn't.
    mutating func interruptionEnded(shouldResume: Bool) -> RemoteOutputKeepAliveAction {
        switch interruption.ended(shouldResume: shouldResume, wantsPlayback: roomPlaying) {
        case .resume:
            return startIfAllowed()
        case .yield:
            yieldedToOtherAudio = true
            return .none
        case .none, .pause:
            return .none
        }
    }

    mutating func startSucceeded() {
        isRunning = true
        lastStartFailed = false
    }

    /// Also reported when the engine dies and can't be restarted.
    mutating func startFailed() {
        isRunning = false
        lastStartFailed = true
    }

    private mutating func startIfAllowed() -> RemoteOutputKeepAliveAction {
        guard !isRunning, !blockedByRoute, !interruption.interruptionActive, !yieldedToOtherAudio else { return .none }
        return .start
    }

    private mutating func stopIfRunning() -> RemoteOutputKeepAliveAction {
        guard isRunning else { return .none }
        isRunning = false
        return .stop
    }
}
