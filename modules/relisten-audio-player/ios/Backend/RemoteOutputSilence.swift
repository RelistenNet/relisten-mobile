import AVFoundation
import Foundation

private let silenceLog = RelistenPlaybackLogger(layer: .backend, category: .lifecycle)

/// Renders silence through the app's playback audio session so iOS keeps the
/// app running while a Sonos room plays (remote mode's keep-alive).
///
/// This is its own small engine rather than silent PCM fed through
/// `GaplessMP3Player`: that player creates its output graph per prepared
/// source and discards it on stop, and its status, progress and snapshots
/// would report silence as playback to JavaScript. The audio session is still
/// the backend's one session, activated through `AudioSessionController`.
///
/// Confined to the backend queue.
final class RemoteOutputSilence {
    private let ownerQueue: DispatchQueue
    private var engine: AVAudioEngine?
    private var configurationChangeObserver: NSObjectProtocol?
    /// Paused on purpose (`pause()`), so a configuration change mustn't restart it.
    private var isPaused = false
    /// Called on the owner queue when iOS stopped the engine and it couldn't
    /// restart, so the keep-alive no longer keeps the app running.
    private let onSilenceLost: () -> Void

    init(ownerQueue: DispatchQueue, onSilenceLost: @escaping () -> Void) {
        self.ownerQueue = ownerQueue
        self.onSilenceLost = onSilenceLost
    }

    deinit {
        if let configurationChangeObserver {
            NotificationCenter.default.removeObserver(configurationChangeObserver)
        }
    }

    /// Starts rendering. The caller activates the audio session first.
    func start() throws {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        let engine = self.engine ?? makeEngine()
        self.engine = engine
        isPaused = false
        guard !engine.isRunning else { return }
        try engine.start()
        silenceLog.notice("started", "remote output silence")
    }

    /// Stops rendering but keeps the engine, and the active session, so
    /// `start()` resumes without a new activation.
    func pause() {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        guard let engine, !isPaused else { return }
        isPaused = true
        engine.pause()
        silenceLog.notice("paused", "remote output silence")
    }

    func stop() {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        guard let engine else { return }
        engine.stop()
        self.engine = nil
        isPaused = false
        if let configurationChangeObserver {
            NotificationCenter.default.removeObserver(configurationChangeObserver)
            self.configurationChangeObserver = nil
        }
        silenceLog.notice("stopped", "remote output silence")
    }

    private func makeEngine() -> AVAudioEngine {
        let engine = AVAudioEngine()
        // The player's session format; the mixer converts to whatever the route uses.
        let format = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 2)!
        let source = AVAudioSourceNode(format: format) { _, _, _, audioBufferList in
            for buffer in UnsafeMutableAudioBufferListPointer(audioBufferList) {
                if let data = buffer.mData {
                    memset(data, 0, Int(buffer.mDataByteSize))
                }
            }
            return noErr
        }
        engine.attach(source)
        engine.connect(source, to: engine.mainMixerNode, format: format)

        // iOS stops an engine by itself when the output hardware changes,
        // such as Bluetooth connecting. Restart so the keep-alive survives it.
        configurationChangeObserver = NotificationCenter.default.addObserver(
            forName: .AVAudioEngineConfigurationChange,
            object: engine,
            queue: nil
        ) { [weak self, ownerQueue] _ in
            ownerQueue.async { [weak self] in
                guard let self, let engine = self.engine, !self.isPaused, !engine.isRunning else { return }
                do {
                    try engine.start()
                    silenceLog.notice("restarted", "remote output silence after configuration change")
                } catch {
                    silenceLog.error(
                        "failed",
                        "remote output silence restart after configuration change",
                        playbackLogErrorField(String(describing: error))
                    )
                    self.onSilenceLost()
                }
            }
        }
        return engine
    }
}
