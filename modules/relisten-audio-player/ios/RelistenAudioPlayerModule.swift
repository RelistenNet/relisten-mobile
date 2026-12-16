import ExpoModulesCore
import AVFAudio
import Foundation
import UIKit

private let moduleLifecycleLog = RelistenPlaybackLogger(layer: .backend, category: .lifecycle)

struct RelistenStreamable: Record {
    @Field
    var url: URL?

    @Field
    var identifier: String?

    @Field
    var cacheKey: String?

    @Field
    var title: String?

    @Field
    var albumTitle: String?

    @Field
    var albumArt: String?

    @Field
    var artist: String?

    @Field
    var downloadDestination: URL?

    /// The part of the file to play, in ms into the file; absent ends are the file's own.
    @Field
    var startMs: Double?

    @Field
    var endMs: Double?

    @Field
    var crossfadeMs: Double?
}

/// `RelistenRemoteOutputState` in index.ts.
struct RelistenRemoteOutputStateRecord: Record {
    @Field
    var generation: Int = 0

    @Field
    var playing: Bool = false

    @Field
    var title: String = ""

    @Field
    var artist: String = ""

    @Field
    var albumTitle: String = ""

    @Field
    var albumArt: String?

    @Field
    var durationSeconds: Double?

    @Field
    var elapsedSeconds: Double?

    @Field
    var observedAtMs: Double = 0

    var remoteOutputState: RemoteOutputState {
        RemoteOutputState(
            generation: generation,
            playing: playing,
            title: title,
            artist: artist,
            albumTitle: albumTitle,
            albumArt: albumArt,
            durationSeconds: durationSeconds,
            elapsedSeconds: elapsedSeconds,
            observedAtMs: observedAtMs
        )
    }
}

var DEBUG_state = ""

public class RelistenAudioPlayerModule: Module {
    var player: PlaybackBackend?
    private let preview = ClipPreview()
    private let moduleInstanceID = UUID().uuidString
    private var outputRouteObserver: NSObjectProtocol?

    // Each module class must implement the definition function. The definition consists of components
    // that describes the module's functionality and behavior.
    // See https://docs.expo.dev/modules/module-api for more details about available components.
    public func definition() -> ModuleDefinition {
        // Sets the name of the module that JavaScript code will use to refer to the module. Takes a string as an argument.
        // Can be inferred from module's class name, but it's recommended to set it explicitly for clarity.
        // The module will be accessible from `requireNativeModule('RelistenAudioPlayer')` in JavaScript.
        Name("RelistenAudioPlayer")

        OnCreate {
            moduleLifecycleLog.info(
                "created",
                "module instance",
                playbackLogField("id", moduleInstanceID)
            )
            player = makePlaybackBackend()
            player?.delegate = self

            // Route presentation also runs before the first Play and while paused.
            // The backend's observers have a separate lifecycle and control transport.
            outputRouteObserver = NotificationCenter.default.addObserver(
                forName: AVAudioSession.routeChangeNotification,
                object: AVAudioSession.sharedInstance(),
                queue: .main
            ) { [weak self] notification in
                guard let self else { return }
                if AVAudioSession.RouteChangeReason(rawValue: notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt ?? 0) == .oldDeviceUnavailable {
                    self.preview.stop()
                }
                self.sendEvent("onAudioOutputRouteChanged", self.audioOutputRoute())
            }
        }

        OnDestroy {
            if let outputRouteObserver {
                NotificationCenter.default.removeObserver(outputRouteObserver)
                self.outputRouteObserver = nil
            }
            moduleLifecycleLog.info(
                "destroyed",
                "module instance",
                playbackLogField("id", moduleInstanceID)
            )
            DispatchQueue.main.async { [preview] in preview.stop() }
            player?.teardown()
            player = nil
        }

        Events(
            "onError",
            "onPlaybackStateChanged",
            "onPlaybackProgressChanged",
            "onPlaybackSnapshot",
            "onDownloadProgressChanged",
            "onTrackChanged",
            "onRemoteControl",
            "onTrackStreamingCacheComplete",
            "onAudioOutputRouteChanged"
        )

        OnAppEntersBackground {
            DispatchQueue.main.async { [preview] in preview.stop() }
            player?.enqueuePlaybackSnapshot()
        }

        AsyncFunction("previewClip") { (url: URL, startMs: Double, endMs: Double, promise: Promise) in
            self.preview.start(url: url, start: startMs / 1000, end: endMs / 1000, promise: promise)
        }.runOnQueue(.main)

        AsyncFunction("clipPreviewPosition") {
            self.preview.position
        }.runOnQueue(.main)

        AsyncFunction("setClipPreviewPaused") { (paused: Bool) in
            self.preview.setPaused(paused)
        }.runOnQueue(.main)

        AsyncFunction("stopClipPreview") {
            self.preview.stop()
        }.runOnQueue(.main)

        Function("getAudioOutputRoute") {
            self.audioOutputRoute()
        }

        View(RelistenAudioSpectrumView.self) {
            Prop("active") { (view: RelistenAudioSpectrumView, active: Bool) in
                view.isActive = active
            }
            Prop("color") { (view: RelistenAudioSpectrumView, color: UIColor) in
                view.spectrumColor = color
            }
        }

        View(RelistenSystemVolumeView.self) {
            Prop("tint") { (view: RelistenSystemVolumeView, tint: UIColor?) in
                view.tint = tint
            }
        }

        Function("currentDuration") {
            return player?.currentDurationSnapshot
        }

        Function("currentState") {
            return player?.currentStateSnapshot ?? .Stopped
        }

        Function("currentStateStr") {
            return player?.currentStateString ?? String(describing: PlaybackState.Stopped)
        }

        Function("elapsed") {
            return player?.elapsedSnapshot
        }

        Function("volume") {
            return player?.volume ?? 0.0
        }

        Function("setVolume") { (newVolume: Float) in
            return player?.volume = newVolume
        }

        Function("audioAdjustmentCapabilities") {
            AudioAdjustmentConfiguration.capabilitiesDictionary
        }

        Function("setAudioAdjustmentConfiguration") {
            (record: RelistenAudioAdjustmentConfiguration) throws in
            let configuration = try record.validatedConfiguration()
            player?.enqueueSetAudioAdjustmentConfiguration(configuration)
        }

        Function("prepareAudioSession") {
            player?.enqueuePrepareAudioSession()
        }

        AsyncFunction("playbackProgress") { (promise: Promise) in
            guard let player = self.player else {
                promise.resolve(["playbackProgress": nil] as [String: Any?])
                return
            }

            player.requestPlaybackProgress { snapshot in
                promise.resolve([
                    "playbackProgress": [
                        "elapsed": snapshot.elapsed,
                        "duration": snapshot.duration
                    ] as [String: TimeInterval?],
                    "activeTrackDownloadProgress": [
                        "forActiveTrack": true,
                        "downloadedBytes": snapshot.activeTrackDownloadedBytes as Any,
                        "totalBytes": snapshot.activeTrackTotalBytes as Any
                    ] as [String: Any]
                ] as [String: Any])
            }
        }

        AsyncFunction("play") { (streamable: RelistenStreamable, startingAtMs: Int64?, promise: Promise) in
            guard let url = streamable.url,
                  let identifier = streamable.identifier,
                  let cacheKey = streamable.cacheKey,
                  let title = streamable.title,
                  let albumArt = streamable.albumArt,
                  let albumTitle = streamable.albumTitle,
                  let artist = streamable.artist else {
                promise.resolve()
                return
            }

            player?.enqueuePlay(
                RelistenGaplessStreamable(
                    url: url,
                    identifier: identifier,
                    cacheKey: cacheKey,
                    title: title,
                    artist: artist,
                    albumTitle: albumTitle,
                    albumArt: albumArt,
                    downloadDestination: streamable.downloadDestination,
                    startMs: streamable.startMs,
                    endMs: streamable.endMs,
                    crossfadeMs: streamable.crossfadeMs
                ),
                startingAtMs: startingAtMs
            ) {
                promise.resolve()
            }
        }

        Function("setNextStream") { (streamable: RelistenStreamable?) in
            if streamable == nil {
                player?.enqueueSetNextStream(nil)
                return
            }

            guard let streamable = streamable,
                  let url = streamable.url,
                  let identifier = streamable.identifier,
                  let cacheKey = streamable.cacheKey,
                  let title = streamable.title,
                  let albumTitle = streamable.albumTitle,
                  let albumArt = streamable.albumArt,
                  let artist = streamable.artist else {
                return
            }

            player?.enqueueSetNextStream(
                RelistenGaplessStreamable(
                    url: url,
                    identifier: identifier,
                    cacheKey: cacheKey,
                    title: title,
                    artist: artist,
                    albumTitle: albumTitle,
                    albumArt: albumArt,
                    downloadDestination: streamable.downloadDestination,
                    startMs: streamable.startMs,
                    endMs: streamable.endMs,
                    crossfadeMs: streamable.crossfadeMs
                )
            )
        }

        Function("setRepeatMode") { (repeatMode: Int) in
            player?.enqueueSetRepeatMode(repeatMode)
        }

        Function("setShuffleMode") { (shuffleMode: Int) in
            player?.enqueueSetShuffleMode(shuffleMode)
        }

        AsyncFunction("resume") { (promise: Promise) in
            player?.enqueueResume {
                promise.resolve()
            }
        }

        AsyncFunction("pause") { (promise: Promise) in
            player?.enqueuePause {
                promise.resolve()
            }
        }

        AsyncFunction("stop") { (promise: Promise) in
            player?.enqueueStop {
                promise.resolve()
            }
        }

        AsyncFunction("next") { (promise: Promise) in
            player?.enqueueNext {
                promise.resolve()
            }
        }

        AsyncFunction("seekTo") { (pct: Double, promise: Promise) in
            player?.enqueueSeekTo(percent: pct) {
                promise.resolve()
            }
        }

        AsyncFunction("seekToTime") { (timeMs: Int64, promise: Promise) in
            player?.enqueueSeekToTime(timeMs) {
                promise.resolve()
            }
        }

        Function("setRemoteOutput") { (state: RelistenRemoteOutputStateRecord?) in
            player?.enqueueSetRemoteOutput(state?.remoteOutputState)
        }
    }

    /// Read the selected system route without activating or changing the audio session.
    private func audioOutputRoute() -> [String: Any] {
        let outputs = AVAudioSession.sharedInstance().currentRoute.outputs
        let externalOutputs = outputs.filter {
            $0.portType != .builtInSpeaker && $0.portType != .builtInReceiver
        }
        return [
            "name": externalOutputs.map(\.portName).joined(separator: ", "),
            "isExternal": !externalOutputs.isEmpty,
            "kind": externalOutputs.first.map { Self.outputKind($0.portType) } ?? "builtIn"
        ]
    }

    /// The kind of output, so the player can show an AirPlay or Bluetooth icon
    /// rather than one that could be mistaken for a Sonos room.
    private static func outputKind(_ portType: AVAudioSession.Port) -> String {
        switch portType {
        case .airPlay:
            return "airplay"
        case .bluetoothA2DP, .bluetoothLE, .bluetoothHFP:
            return "bluetooth"
        case .headphones, .usbAudio, .lineOut:
            return "wired"
        case .carAudio:
            return "car"
        default:
            return "other"
        }
    }
}

extension RelistenAudioPlayerModule: PlaybackBackendDelegate {
    public func sendAndLogEvent(_ eventName: String, _ body: [String: Any?] = [:]) {
        NSLog("[relisten-audio-player] sendEvent: eventName=\(eventName) body=\(body)")
        self.sendEvent(eventName, body)
    }

    public func streamingCacheCompleted(forStreamable streamable: RelistenGaplessStreamable, bytesWritten: Int) {
        self.sendAndLogEvent("onTrackStreamingCacheComplete", [
            "identifier": streamable.identifier,
            "totalBytes": bytesWritten
        ])
    }

    public func errorStartingStream(error: PlaybackStreamError, forStreamable: RelistenGaplessStreamable) {
        self.sendAndLogEvent("onError", [
            "error": error.eventPayload,
            "identifier": forStreamable.identifier
        ])
    }

    func playbackSnapshot(_ snapshot: PlaybackSnapshot) {
        sendEvent("onPlaybackSnapshot", snapshot.payload)
    }

    public func playbackStateChanged(newPlaybackState playbackState: PlaybackState) {
        if playbackState == .Playing {
            DispatchQueue.main.async { [preview] in preview.stop() }
        }
        self.sendAndLogEvent("onPlaybackStateChanged", [
            "newPlaybackState": String(describing: playbackState)
        ])
    }

    public func playbackProgressChanged(elapsed: TimeInterval?, duration: TimeInterval?) {
        self.sendEvent("onPlaybackProgressChanged", [
            "elapsed": elapsed,
            "duration": duration
        ])
    }

    public func downloadProgressChanged(forActiveTrack: Bool, downloadedBytes: UInt64, totalBytes: UInt64) {
        self.sendEvent("onDownloadProgressChanged", [
            "forActiveTrack": forActiveTrack,
            "downloadedBytes": downloadedBytes,
            "totalBytes": totalBytes
        ])
    }

    public func trackChanged(previousStreamable: RelistenGaplessStreamable?, currentStreamable: RelistenGaplessStreamable?) {
        self.sendAndLogEvent("onTrackChanged", [
            "previousIdentifier": previousStreamable?.identifier,
            "currentIdentifier": currentStreamable?.identifier
        ])
    }

    func remoteControl(method: String, generation: Int?, positionSeconds: TimeInterval?) {
        var body: [String: Any?] = ["method": method]
        if let generation {
            body["generation"] = generation
        }
        if let positionSeconds {
            body["positionSeconds"] = positionSeconds
        }
        self.sendAndLogEvent("onRemoteControl", body)
    }

    public func audioSessionWasSetup() {

    }
}

/// A short, bounded render using the same decoder and clip times as playback.
/// Kept out of the queue, Now Playing and listening history. All access is on
/// the main queue. Stopping during preparation must never start stale audio.
private final class ClipPreview {
    private var active: GaplessMP3Player?
    private var completion: Promise?
    private var preparation: Task<Void, Never>?
    private var startTime: TimeInterval = 0
    private var cacheDirectory: URL?
    private var recentPreview: (url: URL, time: Date, ranges: ClipRangeCache)?

    var position: Double? {
        guard let active, active.isPlaying || active.playbackPhase == .paused else { return nil }
        return (startTime + active.currentTime) * 1000
    }

    func setPaused(_ paused: Bool) {
        guard let active else { return }
        if paused {
            active.pause()
        } else if !active.play() {
            stop(failed: true)
        }
    }

    func start(url: URL, start: TimeInterval, end: TimeInterval, promise: Promise) {
        stop()
        guard start.isFinite, end.isFinite, start >= 0, end > start else {
            promise.reject("invalid_range", "Invalid preview range")
            return
        }
        // Reuse only compressed bytes. Each preview owns its playback state
        // and temporary files, even while a prior preview is tearing down.
        if recentPreview?.url != url || (recentPreview?.time.timeIntervalSinceNow ?? 0) < -60 {
            recentPreview = (url, Date(), ClipRangeCache())
        }
        recentPreview?.time = Date()
        let id = UUID().uuidString
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("Trim-\(id)")
        let manager = MP3SourceManager(cacheDirectory: directory, cacheMode: .disabled, previewCache: recentPreview?.ranges)
        let audio = GaplessMP3Player(sourceManager: manager)
        cacheDirectory = directory
        active = audio
        startTime = start
        completion = promise
        audio.callbackQueue = .main
        audio.runtimeEventHandler = { [weak self, weak audio] event in
            guard let self, let audio, self.active === audio else { return }
            switch event {
            case .playbackFailed: self.stop(failed: true)
            case .playbackFinished: self.stop(finished: true)
            default: break
            }
        }
        let source = GaplessPlaybackSource(id: id, url: url, cacheKey: id, clipStart: start, clipEnd: end)
        preparation = Task { @MainActor [weak self] in
            do {
                try await audio.prepare(current: source, next: nil)
                guard let self, self.active === audio else { return }
                try AudioSessionController().configurePlaybackSession(shouldActivate: true)
                if !audio.play() { self.stop(failed: true) }
            } catch {
                if self?.active === audio { self?.stop(failed: true) }
            }
        }
    }

    func stop(finished: Bool = false, failed: Bool = false) {
        guard let audio = active else { return }
        active = nil
        let task = preparation
        preparation = nil
        task?.cancel()
        audio.pause()
        Task { [cacheDirectory] in
            await task?.value
            await audio.teardown()
            if let cacheDirectory { try? FileManager.default.removeItem(at: cacheDirectory) }
        }
        if failed {
            completion?.reject("clip_preview_failed", "Could not play this clip")
        } else {
            completion?.resolve(finished)
        }
        completion = nil
    }
}
