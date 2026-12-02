import Foundation

/// A system transport command as MPRemoteCommandCenter delivers it.
enum NativeRemoteCommand: Equatable {
    case play
    case pause
    case togglePlayPause
    case changePlaybackPosition(TimeInterval)
    case nextTrack
    case previousTrack
}

/// What a remote-mode command needs to know about the room the lock screen shows.
struct RemoteOutputCommandContext: Equatable {
    let generation: Int
    /// The rate the lock screen shows, including an unconfirmed expectation,
    /// so a toggle does what the listener saw on the button.
    let displayedPlaying: Bool
    let durationSeconds: TimeInterval?
}

enum NativeRemoteCommandRoute: Equatable {
    /// Outside remote mode: the native handlers act as they always have.
    case nativeTransport
    /// In remote mode: JavaScript alone acts, on the room. The native
    /// transport is never touched, so the phone's stream can't start under it.
    case remoteOutput(RemoteOutputCommandEvent)
    case rejected
}

struct NativeRemoteControlForwardingPolicy {
    static func route(
        _ command: NativeRemoteCommand,
        remoteOutput: RemoteOutputCommandContext?
    ) -> NativeRemoteCommandRoute {
        guard let remoteOutput else { return .nativeTransport }

        let remoteCommand: RemoteOutputCommand
        switch command {
        case .play:
            remoteCommand = .play
        case .pause:
            remoteCommand = .pause
        case .togglePlayPause:
            remoteCommand = remoteOutput.displayedPlaying ? .pause : .play
        case .changePlaybackPosition(let requestedTime):
            guard requestedTime.isFinite, requestedTime >= 0 else { return .rejected }
            let duration = remoteOutput.durationSeconds.flatMap { $0.isFinite && $0 > 0 ? $0 : nil }
            remoteCommand = .seek(positionSeconds: duration.map { min(requestedTime, $0) } ?? requestedTime)
        case .nextTrack:
            remoteCommand = .nextTrack
        case .previousTrack:
            remoteCommand = .previousTrack
        }
        return .remoteOutput(RemoteOutputCommandEvent(command: remoteCommand, generation: remoteOutput.generation))
    }

    /// Outside remote mode, decides which methods the native handlers also
    /// report to JavaScript.
    static func shouldForwardToJavaScript(_ method: String) -> Bool {
        switch method {
        // The MPRemoteCommandCenter play/pause handlers already mutate the native
        // player. Forwarding these to JS would let JS issue a second command
        // against a lock-screen snapshot that may be behind the actual audio graph.
        case "pause", "resume", "play":
            return false
        default:
            return true
        }
    }
}
