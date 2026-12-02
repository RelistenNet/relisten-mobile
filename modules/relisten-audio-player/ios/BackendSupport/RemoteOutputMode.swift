import Foundation

// Remote mode: while a remote output (a Sonos room) plays the listener's queue,
// the lock screen shows the room as the app's own and every system command
// goes to JavaScript. These value types hold the decisions; the backend
// (`GaplessMP3PlayerBackend+RemoteOutput.swift`) performs the side effects
// on backendQueue.

/// What JavaScript last confirmed about the room (`RelistenRemoteOutputState`).
struct RemoteOutputState: Equatable {
    /// Increases each time a room takes over. Commands carry it back so
    /// JavaScript can drop one meant for an earlier takeover.
    let generation: Int
    let playing: Bool
    let title: String
    let artist: String
    let albumTitle: String
    let albumArt: String?
    let durationSeconds: TimeInterval?
    let elapsedSeconds: TimeInterval?
    /// Wall-clock milliseconds since 1970 (`Date.now()`) when `elapsedSeconds` was observed.
    let observedAtMs: Double

    var playhead: RemoteOutputPlayhead {
        RemoteOutputPlayhead(playing: playing, elapsedSeconds: elapsedSeconds, observedAtMs: observedAtMs)
    }
}

/// A playhead observed at a wall-clock instant. While playing it advances in
/// real time, so the lock screen can be written with the elapsed time at the
/// moment of writing and iOS extrapolates from there.
struct RemoteOutputPlayhead: Equatable {
    let playing: Bool
    let elapsedSeconds: TimeInterval?
    let observedAtMs: Double

    func elapsed(atMs nowMs: Double, durationSeconds: TimeInterval?) -> TimeInterval? {
        guard let elapsedSeconds, elapsedSeconds.isFinite else { return nil }
        let advanced = playing ? elapsedSeconds + max(0, nowMs - observedAtMs) / 1000 : elapsedSeconds
        let clamped = max(0, advanced)
        guard let durationSeconds, durationSeconds.isFinite, durationSeconds > 0 else { return clamped }
        return min(clamped, durationSeconds)
    }
}

/// A command JavaScript performs on the room. Raw values are the
/// `onRemoteControl` methods.
enum RemoteOutputCommand: Equatable {
    case play
    case pause
    case seek(positionSeconds: TimeInterval)
    case nextTrack
    case previousTrack

    var method: String {
        switch self {
        case .play: return "play"
        case .pause: return "pause"
        case .seek: return "seek"
        case .nextTrack: return "nextTrack"
        case .previousTrack: return "prevTrack"
        }
    }

    var positionSeconds: TimeInterval? {
        if case .seek(let positionSeconds) = self { return positionSeconds }
        return nil
    }
}

/// The `onRemoteControl` event for a command in remote mode.
struct RemoteOutputCommandEvent: Equatable {
    let command: RemoteOutputCommand
    let generation: Int
}

/// The room as the lock screen shows it: the state JavaScript last confirmed,
/// or, for a few seconds after a command, the state that command should
/// produce. Control Center reads the Now Playing rate as soon as a command
/// handler returns, so the expected state is written before then. JavaScript
/// sends a state after every command, even an unchanged one; if none arrives
/// within `confirmationTimeout`, the confirmed state comes back, so a command
/// the room refused can't leave a wrong play button behind.
struct RemoteOutputPresentation: Equatable {
    static let confirmationTimeout: TimeInterval = 5

    private struct Expectation: Equatable {
        let playhead: RemoteOutputPlayhead
        /// `ProcessInfo.systemUptime` after which the confirmed state is restored.
        let deadline: TimeInterval
    }

    private(set) var confirmed: RemoteOutputState
    private var expectation: Expectation?

    init(confirmed: RemoteOutputState) {
        self.confirmed = confirmed
    }

    var playhead: RemoteOutputPlayhead {
        expectation?.playhead ?? confirmed.playhead
    }

    var isAwaitingConfirmation: Bool {
        expectation != nil
    }

    /// Any state from JavaScript replaces an expectation, whether or not it matches.
    mutating func confirm(_ state: RemoteOutputState) {
        confirmed = state
        expectation = nil
    }

    /// Shows what `command` should produce. Returns the uptime at which the
    /// caller should call `restoreIfUnconfirmed`, or nil when the command
    /// changes nothing the lock screen shows before the room reports back.
    mutating func expect(_ command: RemoteOutputCommand, nowMs: Double, nowUptime: TimeInterval) -> TimeInterval? {
        let current = playhead
        let currentElapsed = current.elapsed(atMs: nowMs, durationSeconds: confirmed.durationSeconds)
        let expected: RemoteOutputPlayhead
        switch command {
        case .play:
            expected = RemoteOutputPlayhead(playing: true, elapsedSeconds: currentElapsed, observedAtMs: nowMs)
        case .pause:
            expected = RemoteOutputPlayhead(playing: false, elapsedSeconds: currentElapsed, observedAtMs: nowMs)
        case .seek(let positionSeconds):
            expected = RemoteOutputPlayhead(playing: current.playing, elapsedSeconds: positionSeconds, observedAtMs: nowMs)
        case .nextTrack, .previousTrack:
            // The next title isn't known here; the room's next state brings it.
            return nil
        }

        let deadline = nowUptime + Self.confirmationTimeout
        expectation = Expectation(playhead: expected, deadline: deadline)
        return deadline
    }

    /// Restores the confirmed state once the newest expectation's deadline has
    /// passed. Returns true when it did, so the caller rewrites Now Playing.
    /// Timers for older expectations find a later deadline and do nothing.
    mutating func restoreIfUnconfirmed(nowUptime: TimeInterval) -> Bool {
        guard let expectation, nowUptime >= expectation.deadline else { return false }
        self.expectation = nil
        return true
    }
}

/// Remote mode's state, from the first `setRemoteOutput` state until `null`.
struct RemoteOutputMode: Equatable {
    private(set) var presentation: RemoteOutputPresentation
    var keepAlive: RemoteOutputKeepAlive

    init(confirmed: RemoteOutputState, routeBlocksKeepAlive: Bool) {
        presentation = RemoteOutputPresentation(confirmed: confirmed)
        keepAlive = RemoteOutputKeepAlive(blockedByRoute: routeBlocksKeepAlive)
    }

    var commandContext: RemoteOutputCommandContext {
        RemoteOutputCommandContext(
            generation: presentation.confirmed.generation,
            displayedPlaying: presentation.playhead.playing,
            durationSeconds: presentation.confirmed.durationSeconds
        )
    }

    mutating func confirm(_ state: RemoteOutputState, nowUptime: TimeInterval) -> RemoteOutputKeepAliveAction {
        if state.generation != presentation.confirmed.generation {
            keepAlive.roomTookOver()
        }
        presentation.confirm(state)
        return keepAlive.roomStateConfirmed(playing: state.playing, now: nowUptime)
    }

    /// Returns the uptime deadline for `restoreIfUnconfirmed`, if the command
    /// changed what the lock screen shows.
    mutating func expect(_ command: RemoteOutputCommand, nowMs: Double, nowUptime: TimeInterval) -> TimeInterval? {
        presentation.expect(command, nowMs: nowMs, nowUptime: nowUptime)
    }

    mutating func restoreIfUnconfirmed(nowUptime: TimeInterval) -> Bool {
        presentation.restoreIfUnconfirmed(nowUptime: nowUptime)
    }
}
