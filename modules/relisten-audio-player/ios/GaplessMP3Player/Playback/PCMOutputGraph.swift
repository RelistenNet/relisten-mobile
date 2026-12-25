import AVFoundation
import Dispatch
import Foundation

private let outputGraphLifecycleLog = RelistenPlaybackLogger(layer: .player, category: .lifecycle)

/// Owns the single continuous output timeline for playback.
///
/// The design docs explicitly call for "one persistent output graph and swap PCM
/// producers, not players". Keeping one `AVAudioEngine` + `AVAudioPlayerNode` avoids
/// a discontinuity at the boundary and gives the coordinator one place to measure
/// scheduled-vs-rendered time.
final class PCMOutputGraph: PCMOutputControlling, @unchecked Sendable {
    private let ownerQueue: DispatchQueue
    /// Internal so tests can stop it the way iOS does on a hardware change.
    let engine = AVAudioEngine()
    private let playerNode = AVAudioPlayerNode()
    private let equalizer = AVAudioUnitEQ(numberOfBands: AudioAdjustmentConfiguration.frequenciesHz.count)
    private let spectrumTap = AudioSpectrumTap()
    private let format: AVAudioFormat
    private var bufferGeneration: UInt64 = 0
    private var pendingBufferCount = 0
    private var decodeFinished = false
    private var wantsPlayback = false
    private var lastKnownTime: TimeInterval = 0
    private var timelineOffset: TimeInterval = 0
    private var appliedAudioAdjustmentConfiguration: AudioAdjustmentConfiguration = .disabled
    private var targetAudioAdjustmentConfiguration: AudioAdjustmentConfiguration = .disabled
    private var rampGeneration = 0
    private var configurationChangeObserver: NSObjectProtocol?

    /// Called on the owner queue after iOS stops the engine by itself. The
    /// queued audio is gone by then, so the owner restarts decoding.
    var onEngineStoppedBySystem: (@Sendable () -> Void)?

    init(sampleRate: Double, channelCount: Int, ownerQueue: DispatchQueue) throws {
        self.ownerQueue = ownerQueue
        dispatchPrecondition(condition: .onQueue(ownerQueue))

        guard let format = AVAudioFormat(
            commonFormat: .pcmFormatFloat32,
            sampleRate: sampleRate,
            channels: AVAudioChannelCount(channelCount),
            interleaved: false
        ) else {
            throw GaplessMP3PlayerError.unsupportedFormat("Could not create playback format")
        }

        self.format = format
        engine.attach(playerNode)
        engine.attach(equalizer)
        engine.connect(playerNode, to: equalizer, format: format)
        engine.connect(equalizer, to: engine.mainMixerNode, format: format)
        configureEqualizerBands()
        applyEqualizerValues(.disabled)
        spectrumTap.attach(to: engine.mainMixerNode)
        // Preparing a source (including after media-services reset) does not
        // grant session ownership. Start only from the activated play path.
        engine.prepare()

        configurationChangeObserver = NotificationCenter.default.addObserver(
            forName: .AVAudioEngineConfigurationChange,
            object: engine,
            queue: nil
        ) { [weak self, ownerQueue] _ in
            ownerQueue.async { [weak self] in
                self?.handleEngineConfigurationChange()
            }
        }
    }

    deinit {
        if let configurationChangeObserver {
            NotificationCenter.default.removeObserver(configurationChangeObserver)
        }
        spectrumTap.detach()
    }

    var isPlaying: Bool {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        return playerNode.isPlaying
    }

    var isEngineRunning: Bool {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        return engine.isRunning
    }

    var audioAdjustmentConfigurationSnapshot: AudioAdjustmentConfiguration {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        return appliedAudioAdjustmentConfiguration
    }

    var isEqualizerBypassed: Bool {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        return equalizer.bypass
    }

    var equalizerGlobalGainDb: Float {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        return equalizer.globalGain
    }

    var volume: Float {
        get {
            dispatchPrecondition(condition: .onQueue(ownerQueue))
            return engine.mainMixerNode.outputVolume
        }
        set {
            dispatchPrecondition(condition: .onQueue(ownerQueue))
            engine.mainMixerNode.outputVolume = newValue
        }
    }

    var isFinished: Bool {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        return decodeFinished && pendingBufferCount == 0 && !playerNode.isPlaying
    }

    func applyAudioAdjustmentConfiguration(
        _ configuration: AudioAdjustmentConfiguration,
        animated: Bool
    ) {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        guard configuration != targetAudioAdjustmentConfiguration else { return }

        targetAudioAdjustmentConfiguration = configuration
        rampGeneration += 1
        let generation = rampGeneration

        guard animated, appliedAudioAdjustmentConfiguration.enabled || configuration.enabled else {
            appliedAudioAdjustmentConfiguration = configuration
            applyEqualizerValues(configuration)
            return
        }

        let startingConfiguration = appliedAudioAdjustmentConfiguration
        let stepCount = 5
        for step in 1 ... stepCount {
            ownerQueue.asyncAfter(deadline: .now() + .milliseconds(step * 10)) { [weak self] in
                guard let self, generation == self.rampGeneration else { return }
                let progress = Float(step) / Float(stepCount)
                let interpolated = self.interpolateAudioAdjustmentConfiguration(
                    from: startingConfiguration,
                    to: configuration,
                    progress: progress
                )
                if step == stepCount {
                    self.applyEqualizerValues(configuration)
                    self.appliedAudioAdjustmentConfiguration = configuration
                } else {
                    self.applyEqualizerValues(interpolated)
                    self.appliedAudioAdjustmentConfiguration = interpolated
                }
            }
        }
    }

    /// Resets graph state for a new logical playback session while preserving the
    /// underlying engine object. Paused seeks can keep the engine paused, while
    /// play/restart paths can explicitly warm it before scheduling resumes.
    func reset(timelineOffset: TimeInterval, startEngine: Bool) throws {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        // The new session's explicit offset replaces the old clock, including on backward seeks.
        self.timelineOffset = timelineOffset
        self.lastKnownTime = timelineOffset
        bufferGeneration &+= 1
        self.pendingBufferCount = 0
        self.decodeFinished = false
        self.wantsPlayback = false
        playerNode.stop()
        playerNode.reset()
        if startEngine {
            try startEngineIfNeeded(context: "reset")
        }
    }

    /// Schedules already-trimmed PCM onto the single output node.
    ///
    /// The graph is intentionally agnostic about tracks. By the time audio reaches this
    /// layer it is just one continuous PCM timeline.
    func schedule(_ chunk: PCMChunk, playedBack: (@Sendable () -> Void)?) throws {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        let buffer = try chunk.toAVAudioPCMBuffer(interleaved: false)
        let generation = bufferGeneration
        pendingBufferCount += 1
        playerNode.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { [weak self, ownerQueue] _ in
            ownerQueue.async { [weak self] in
                // stop() also drains discarded buffers. They belong to the old timeline.
                guard let self, self.bufferGeneration == generation else { return }
                self.handleScheduledBufferDrain(playedBack: playedBack)
            }
        }
        if wantsPlayback && !playerNode.isPlaying {
            try startEngineIfNeeded(context: "schedule")
            playerNode.play()
        }
    }

    /// Defers `play()` until at least one buffer is queued so "ready to play" can mean
    /// actual buffered audio, not just an empty node in the playing state.
    func requestPlay() throws {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        wantsPlayback = true
        if pendingBufferCount > 0 && !playerNode.isPlaying {
            try startEngineIfNeeded(context: "requestPlay")
            playerNode.play()
        }
    }

    /// iOS stops the engine by itself when the output hardware changes: a
    /// phone call switching to call audio and back, or a route with another
    /// sample rate. It drops the queued buffers, and the player node goes on
    /// reporting `isPlaying`, so nothing here would notice. The owner restarts
    /// decoding from the current position, which starts the engine again.
    private func handleEngineConfigurationChange() {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        outputGraphLifecycleLog.notice(
            "received",
            "output engine configuration change",
            playbackLogBoolField("running", engine.isRunning),
            playbackLogBoolField("nodePlaying", playerNode.isPlaying),
            playbackLogBoolField("wants", wantsPlayback),
            playbackLogIntegerField("pending", pendingBufferCount)
        )

        guard !engine.isRunning else { return }
        onEngineStoppedBySystem?()
    }

    func pause() {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        updateLastKnownTime()
        wantsPlayback = false
        playerNode.pause()
        if engine.isRunning {
            engine.pause()
            outputGraphLifecycleLog.info(
                "paused",
                "output engine",
                playbackLogIntegerField("pending", pendingBufferCount),
                playbackLogDurationField("time", lastKnownTime)
            )
        }
    }

    /// Signals that decode has no more chunks to schedule. `isFinished` still waits for
    /// the final queued buffers to drain from the player node.
    func markDecodeFinished() {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        decodeFinished = true
    }

    /// Returns a monotonic time within the current output timeline. Reset establishes
    /// a new timeline at the requested offset, which may be earlier after a backward seek.
    /// Unavailable or invalid render timestamps leave the cached time unchanged.
    func currentTime() -> TimeInterval {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        if let elapsed = Self.elapsedTime(
            for: playerNode.lastRenderTime,
            playerTime: { playerNode.playerTime(forNodeTime: $0) }
        ) {
            lastKnownTime = max(timelineOffset + elapsed, lastKnownTime)
        }
        return lastKnownTime
    }

    static func elapsedTime(
        for renderTime: AVAudioTime?,
        playerTime: (AVAudioTime) -> AVAudioTime?
    ) -> TimeInterval? {
        // A non-nil AVAudioTime can have neither clock valid during engine transitions.
        // Passing it to playerTime(forNodeTime:) raises an NSException (RELISTEN-MOBILE-26Z).
        guard let renderTime, renderTime.isSampleTimeValid || renderTime.isHostTimeValid,
              let time = playerTime(renderTime), time.isSampleTimeValid,
              time.sampleRate.isFinite, time.sampleRate > 0 else { return nil }
        let elapsed = Double(time.sampleTime) / time.sampleRate
        return elapsed.isFinite ? elapsed : nil
    }

    private func updateLastKnownTime() {
        _ = currentTime()
    }

    private func configureEqualizerBands() {
        for (index, parameters) in equalizer.bands.enumerated() {
            let frequency = AudioAdjustmentConfiguration.frequenciesHz[index]
            parameters.filterType = .parametric
            parameters.bandwidth = 1
            parameters.frequency = min(frequency, Float(format.sampleRate / 2) - 1)
            parameters.bypass = frequency >= Float(format.sampleRate / 2)
        }
    }

    private func applyEqualizerValues(_ configuration: AudioAdjustmentConfiguration) {
        for (index, parameters) in equalizer.bands.enumerated() {
            parameters.gain = configuration.bandGainsDb[index]
        }
        equalizer.globalGain = configuration.effectiveGlobalGainDb
        equalizer.bypass = !configuration.enabled
    }

    private func interpolateAudioAdjustmentConfiguration(
        from start: AudioAdjustmentConfiguration,
        to target: AudioAdjustmentConfiguration,
        progress: Float
    ) -> AudioAdjustmentConfiguration {
        let startGains = start.enabled ? start.bandGainsDb : Array(repeating: 0, count: start.bandGainsDb.count)
        let targetGains = target.enabled ? target.bandGainsDb : Array(repeating: 0, count: target.bandGainsDb.count)
        let startReduction = start.enabled ? start.extraVolumeReductionDb : 0
        let targetReduction = target.enabled ? target.extraVolumeReductionDb : 0

        return AudioAdjustmentConfiguration(
            enabled: true,
            bandGainsDb: zip(startGains, targetGains).map { startGain, targetGain in
                startGain + (targetGain - startGain) * progress
            },
            extraVolumeReductionDb: startReduction + (targetReduction - startReduction) * progress
        )
    }

    private func startEngineIfNeeded(context: String) throws {
        guard !engine.isRunning else { return }
        do {
            try engine.start()
        } catch {
            throw GaplessMP3PlayerError.audioPipeline("Could not start output engine during \(context): \(error)")
        }
        outputGraphLifecycleLog.notice(
            "started",
            "output engine",
            playbackLogField("ctx", context),
            playbackLogIntegerField("pending", pendingBufferCount),
            playbackLogBoolField("wants", wantsPlayback)
        )
    }

    private func handleScheduledBufferDrain(playedBack: (@Sendable () -> Void)?) {
        dispatchPrecondition(condition: .onQueue(ownerQueue))
        pendingBufferCount = max(pendingBufferCount - 1, 0)
        playedBack?()
    }
}
