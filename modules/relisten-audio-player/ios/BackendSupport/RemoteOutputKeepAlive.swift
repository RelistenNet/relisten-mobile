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
    /// How long silence continues after the room pauses, so a quick resume
    /// doesn't need a fresh activation that iOS might refuse in the background.
    static let pauseHold: TimeInterval = 60

    /// Set by `startSucceeded`; cleared when an event returns `.stop` or the
    /// engine dies (`startFailed`).
    private(set) var isRunning = false
    /// Uptime at which a paused room's keep-alive ends.
    private(set) var releaseDeadline: TimeInterval?
    /// AirPlay or CarPlay: silence would take over the TV's or the car's audio.
    private(set) var blockedByRoute: Bool
    private(set) var isInterrupted = false
    /// Another app took the audio session. The room keeps playing, but the
    /// lock screen belongs to that app until the listener acts on the room.
    private(set) var yieldedToOtherAudio = false
    private(set) var lastStartFailed = false
    private var roomPlaying = false
    private var wasRunningWhenInterrupted = false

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

    mutating func roomStateConfirmed(playing: Bool, now: TimeInterval) -> RemoteOutputKeepAliveAction {
        let startedPlaying = playing && !roomPlaying
        roomPlaying = playing

        guard playing else {
            if isRunning, releaseDeadline == nil {
                releaseDeadline = now + Self.pauseHold
            }
            return .none
        }

        releaseDeadline = nil
        if startedPlaying {
            // The room starting is the listener acting, from this phone or
            // another controller, so Relisten takes the lock screen back.
            yieldedToOtherAudio = false
        }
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
        releaseDeadline = roomPlaying ? nil : now + Self.pauseHold
        return startIfAllowed()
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
        // Repeated began notifications describe the same interruption.
        guard !isInterrupted else { return .none }
        isInterrupted = true
        wasRunningWhenInterrupted = isRunning
        releaseDeadline = nil
        return stopIfRunning()
    }

    /// Mirrors local playback: only iOS's `shouldResume` restarts audio after
    /// an interruption. Without it another app has the session, so Relisten
    /// yields the lock screen.
    mutating func interruptionEnded(shouldResume: Bool) -> RemoteOutputKeepAliveAction {
        guard isInterrupted else { return .none }
        isInterrupted = false
        // A start refused before the interruption counts as wanted: the room
        // plays, and shouldResume is a moment iOS allows activation.
        let wantedRunning = wasRunningWhenInterrupted || (lastStartFailed && roomPlaying)
        wasRunningWhenInterrupted = false
        guard wantedRunning else { return .none }

        guard shouldResume else {
            yieldedToOtherAudio = true
            return .none
        }
        return roomPlaying ? startIfAllowed() : .none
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
        guard !isRunning, !blockedByRoute, !isInterrupted, !yieldedToOtherAudio else { return .none }
        return .start
    }

    private mutating func stopIfRunning() -> RemoteOutputKeepAliveAction {
        guard isRunning else { return .none }
        isRunning = false
        return .stop
    }
}
