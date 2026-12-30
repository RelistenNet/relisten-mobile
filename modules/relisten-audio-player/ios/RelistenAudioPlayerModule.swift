import ExpoModulesCore
import AVFAudio
import Foundation
import UIKit

private let moduleLifecycleLog = RelistenPlaybackLogger(layer: .backend, category: .lifecycle)

@Record
struct RelistenStreamable {
    var url: URL?

    var identifier: String?

    var cacheKey: String?

    var title: String?

    var albumTitle: String?

    var albumArt: String?

    var artist: String?

    var downloadDestination: URL?

    /// The part of the file to play, in ms into the file; absent ends are the file's own.
    var startMs: Double?

    var endMs: Double?

    var crossfadeMs: Double?

    var stream: RelistenGaplessStreamable? {
        guard let url, let identifier, let cacheKey, let title, let artist, let albumTitle, let albumArt else {
            return nil
        }
        return RelistenGaplessStreamable(
            url: url, identifier: identifier, cacheKey: cacheKey, title: title,
            artist: artist, albumTitle: albumTitle, albumArt: albumArt,
            downloadDestination: downloadDestination, startMs: startMs, endMs: endMs, crossfadeMs: crossfadeMs
        )
    }
}

/// `RelistenRemoteOutputState` in index.ts.
@Record
struct RelistenRemoteOutputStateRecord {
    var generation: Int = 0

    var playing: Bool = false

    var title: String = ""

    var artist: String = ""

    var albumTitle: String = ""

    var albumArt: String?

    var durationSeconds: Double?

    var elapsedSeconds: Double?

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

@ExpoModule("RelistenAudioPlayer")
public final class RelistenAudioPlayerModule: Module {
    var player: PlaybackBackend?
    private let preview = ClipPreview()
    private let moduleInstanceID = UUID().uuidString
    private var outputRouteObserver: NSObjectProtocol?

    @Event("onError")
    private var onError: (sending [String: Any?]) -> Void
    @Event("onPlaybackStateChanged")
    private var onPlaybackStateChanged: (sending [String: Any?]) -> Void
    @Event("onPlaybackProgressChanged")
    private var onPlaybackProgressChanged: (sending [String: Any?]) -> Void
    @Event("onPlaybackSnapshot")
    private var onPlaybackSnapshot: (sending [String: Any?]) -> Void
    @Event("onDownloadProgressChanged")
    private var onDownloadProgressChanged: (sending [String: Any?]) -> Void
    @Event("onTrackChanged")
    private var onTrackChanged: (sending [String: Any?]) -> Void
    @Event("onRemoteControl")
    private var onRemoteControl: (sending [String: Any?]) -> Void
    @Event("onTrackStreamingCacheComplete")
    private var onTrackStreamingCacheComplete: (sending [String: Any?]) -> Void
    @Event("onAudioOutputRouteChanged")
    private var onAudioOutputRouteChanged: (sending [String: Any?]) -> Void

    public override func didCreate() {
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
            self.onAudioOutputRouteChanged(Self.audioOutputRoute())
        }
    }

    public override func willDestroy() {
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

    public override func appDidEnterBackground() {
        preview.stop()
        player?.enqueuePlaybackSnapshot()
    }

    // Keep the existing native view names and prop converters for requireNativeViewManager.
    public func definition() -> ModuleDefinition {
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
    }

    @JS @MainActor
    func previewClip(url: URL, startMs: Double, endMs: Double) async throws -> Bool {
        try await withCheckedThrowingContinuation { completion in
            preview.start(url: url, start: startMs / 1000, end: endMs / 1000, completion: completion)
        }
    }

    @JS @MainActor
    func clipPreviewPosition() async -> Double? { preview.position }

    @JS @MainActor
    func setClipPreviewPaused(paused: Bool) async { preview.setPaused(paused) }

    @JS @MainActor
    func stopClipPreview() async { preview.stop() }

    @JS
    func currentDuration() -> Double? { player?.currentDurationSnapshot }

    @JS
    func currentState() -> PlaybackState { player?.currentStateSnapshot ?? .Stopped }

    @JS
    func currentStateStr() -> String { player?.currentStateString ?? PlaybackState.Stopped.rawValue }

    @JS
    func elapsed() -> Double? { player?.elapsedSnapshot }

    @JS
    func volume() -> Float { player?.volume ?? 0 }

    @JS
    func setVolume(newVolume: Float) { player?.volume = newVolume }

    @JS
    func audioAdjustmentCapabilities() -> [String: Any] {
        AudioAdjustmentConfiguration.capabilitiesDictionary
    }

    @JS
    func setAudioAdjustmentConfiguration(record: RelistenAudioAdjustmentConfiguration) throws {
        let configuration = try record.validatedConfiguration()
        player?.enqueueSetAudioAdjustmentConfiguration(configuration)
    }

    @JS
    func prepareAudioSession() { player?.enqueuePrepareAudioSession() }

    @JS
    func playbackProgress() async -> [String: Any?] {
        guard let player else { return ["playbackProgress": nil] }
        let snapshot = await withCheckedContinuation { completion in
            player.requestPlaybackProgress { completion.resume(returning: $0) }
        }
        return [
            "playbackProgress": [
                "elapsed": snapshot.elapsed,
                "duration": snapshot.duration
            ],
            "activeTrackDownloadProgress": [
                "forActiveTrack": true,
                "downloadedBytes": snapshot.activeTrackDownloadedBytes.map(Double.init),
                "totalBytes": snapshot.activeTrackTotalBytes.map(Double.init)
            ] as [String: Any?]
        ]
    }

    @JS
    func play(streamable: RelistenStreamable, startingAtMs: Int64?) async {
        guard let player, let stream = streamable.stream else { return }
        await withCheckedContinuation { completion in
            player.enqueuePlay(stream, startingAtMs: startingAtMs) { completion.resume() }
        }
    }

    @JS
    func setNextStream(streamable: RelistenStreamable?) {
        let stream = streamable?.stream
        if streamable == nil || stream != nil {
            player?.enqueueSetNextStream(stream)
        }
    }

    @JS
    func setRepeatMode(repeatMode: Int) { player?.enqueueSetRepeatMode(repeatMode) }

    @JS
    func setShuffleMode(shuffleMode: Int) { player?.enqueueSetShuffleMode(shuffleMode) }

    @JS
    func resume() async {
        guard let player else { return }
        await withCheckedContinuation { completion in
            player.enqueueResume { completion.resume() }
        }
    }

    @JS
    func pause() async {
        guard let player else { return }
        await withCheckedContinuation { completion in
            player.enqueuePause { completion.resume() }
        }
    }

    @JS
    func stop() async {
        guard let player else { return }
        await withCheckedContinuation { completion in
            player.enqueueStop { completion.resume() }
        }
    }

    @JS
    func next() async {
        guard let player else { return }
        await withCheckedContinuation { completion in
            player.enqueueNext { completion.resume() }
        }
    }

    @JS
    func seekTo(pct: Double) async {
        guard let player else { return }
        await withCheckedContinuation { completion in
            player.enqueueSeekTo(percent: pct) { completion.resume() }
        }
    }

    @JS
    func seekToTime(timeMs: Int64) async {
        guard let player else { return }
        await withCheckedContinuation { completion in
            player.enqueueSeekToTime(timeMs) { completion.resume() }
        }
    }

    @JS
    func setRemoteOutput(state: RelistenRemoteOutputStateRecord?) {
        player?.enqueueSetRemoteOutput(state?.remoteOutputState)
    }

    @JS
    func getAudioOutputRoute() -> [String: Any] { Self.audioOutputRoute() }

    /// Read the selected system route without activating or changing the audio session.
    private static func audioOutputRoute() -> [String: Any] {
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
    public func streamingCacheCompleted(forStreamable streamable: RelistenGaplessStreamable, bytesWritten: Int) {
        onTrackStreamingCacheComplete([
            "identifier": streamable.identifier,
            "totalBytes": bytesWritten
        ])
    }

    public func errorStartingStream(error: PlaybackStreamError, forStreamable: RelistenGaplessStreamable) {
        onError([
            "error": error.eventPayload,
            "identifier": forStreamable.identifier
        ])
    }

    func playbackSnapshot(_ snapshot: PlaybackSnapshot) {
        onPlaybackSnapshot(snapshot.payload)
    }

    public func playbackStateChanged(newPlaybackState playbackState: PlaybackState) {
        if playbackState == .Playing {
            DispatchQueue.main.async { [preview] in preview.stop() }
        }
        onPlaybackStateChanged([
            "newPlaybackState": String(describing: playbackState)
        ])
    }

    public func playbackProgressChanged(elapsed: TimeInterval?, duration: TimeInterval?) {
        onPlaybackProgressChanged([
            "elapsed": elapsed,
            "duration": duration
        ])
    }

    public func downloadProgressChanged(forActiveTrack: Bool, downloadedBytes: UInt64, totalBytes: UInt64) {
        onDownloadProgressChanged([
            "forActiveTrack": forActiveTrack,
            "downloadedBytes": Double(downloadedBytes),
            "totalBytes": Double(totalBytes)
        ])
    }

    public func trackChanged(previousStreamable: RelistenGaplessStreamable?, currentStreamable: RelistenGaplessStreamable?) {
        onTrackChanged([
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
        onRemoteControl(body)
    }

    public func audioSessionWasSetup() {

    }
}

/// A short, bounded render using the same decoder and clip times as playback.
/// Kept out of the queue, Now Playing and listening history. All access is on
/// the main queue. Stopping during preparation must never start stale audio.
private final class ClipPreview {
    private var active: GaplessMP3Player?
    private var completion: CheckedContinuation<Bool, Error>?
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

    func start(url: URL, start: TimeInterval, end: TimeInterval, completion: CheckedContinuation<Bool, Error>) {
        stop()
        guard start.isFinite, end.isFinite, start >= 0, end > start else {
            completion.resume(throwing: Exception(name: "ClipPreview", description: "Invalid preview range", code: "invalid_range"))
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
        self.completion = completion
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
            completion?.resume(throwing: Exception(name: "ClipPreview", description: "Could not play this clip", code: "clip_preview_failed"))
        } else {
            completion?.resume(returning: finished)
        }
        completion = nil
    }
}
