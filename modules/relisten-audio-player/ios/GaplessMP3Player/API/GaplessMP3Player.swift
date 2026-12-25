import Dispatch
import Foundation

private let playerLifecycleLog = RelistenPlaybackLogger(layer: .player, category: .lifecycle)

protocol PCMOutputControlling: AnyObject, Sendable {
    var isPlaying: Bool { get }
    var isEngineRunning: Bool { get }
    /// Set by the player, which hops to its own queue when it fires.
    var onEngineStoppedBySystem: (@Sendable () -> Void)? { get set }
    var volume: Float { get set }
    func applyAudioAdjustmentConfiguration(
        _ configuration: AudioAdjustmentConfiguration,
        animated: Bool
    )
    func reset(timelineOffset: TimeInterval, startEngine: Bool) throws
    func requestPlay() throws
    func schedule(_ chunk: PCMChunk, playedBack: (@Sendable () -> Void)?) throws
    func pause()
    func markDecodeFinished()
    func currentTime() -> TimeInterval
}

private final class LockedValue<Value>: @unchecked Sendable {
    private let lock = NSLock()
    private var value: Value

    init(_ value: Value) {
        self.value = value
    }

    func get() -> Value {
        lock.lock()
        defer { lock.unlock() }
        return value
    }

    func withValue<T>(_ body: (inout Value) throws -> T) rethrows -> T {
        lock.lock()
        defer { lock.unlock() }
        return try body(&value)
    }
}

/// The playback queue invalidates work synchronously. The coordinator also
/// checks it after suspending, before committing results for a replaced track.
final class PlaybackOperation: Sendable {
    private let cancelled = LockedValue(false)

    var isCancelled: Bool { cancelled.get() }

    func cancel() { cancelled.withValue { $0 = true } }

    func checkCancellation() throws {
        if isCancelled { throw CancellationError() }
    }
}

public final class GaplessMP3Player: @unchecked Sendable {
    private struct PendingTrackTransition: Sendable {
        var report: GaplessPreparationReport
        var boundaryTime: TimeInterval
    }

    private struct ScheduledTrackBoundary: Sendable {
        var callbackID: UUID
        var sourceID: String
    }

    private struct PlaybackState {
        var outputGraph: PCMOutputControlling?
        var currentSource: GaplessPlaybackSource?
        var nextSource: GaplessPlaybackSource?
        var activePipelineSessionID: String?
        var playbackPhase: GaplessPlaybackPhase = .stopped
        var requestedStartTime: TimeInterval = 0
        var publicTimelineOffset: TimeInterval = 0
        var pendingTrackTransition: PendingTrackTransition?
        var coordinatorTransitionPromotionNeeded = false
        var latestPreparationReport: GaplessPreparationReport?
        var lastPlaybackFailure: GaplessPlaybackFailure?
        var suppressPlaybackFinishedEvent = false
        var scheduledTrackBoundaries: [ScheduledTrackBoundary] = []
        var volume: Float = 1.0
        var audioAdjustmentConfiguration: AudioAdjustmentConfiguration = .disabled
    }

    private struct PlaybackSnapshot: Sendable {
        var currentTime: TimeInterval = 0
        var sampledAtUptime: TimeInterval = ProcessInfo.processInfo.systemUptime
        var duration: TimeInterval?
        var isPlaying = false
        var playbackPhase: GaplessPlaybackPhase = .stopped
        var latestPreparationReport: GaplessPreparationReport?
        var currentSource: GaplessPlaybackSource?
        var nextSource: GaplessPlaybackSource?
        var publicTimelineOffset: TimeInterval = 0
        var pendingTrackTransition: PendingTrackTransition?
        var requestedStartTime: TimeInterval = 0
        var playbackFailure: GaplessPlaybackFailure?
    }

    private struct PresentedSnapshot {
        var currentTime: TimeInterval
        var duration: TimeInterval?
        var isPlaying: Bool
        var playbackPhase: GaplessPlaybackPhase
        var latestPreparationReport: GaplessPreparationReport?
        var currentSource: GaplessPlaybackSource?
        var nextSource: GaplessPlaybackSource?
        var playbackFailure: GaplessPlaybackFailure?
    }

    private struct CallbackConfiguration {
        var runtimeEventHandler: (@Sendable (GaplessRuntimeEvent) -> Void)?
        var httpLogHandler: (@Sendable (GaplessHTTPLogEvent) -> Void)?
        var callbackQueue: DispatchQueue?
        var sessionID: String?
    }

    private enum TrackBoundaryOutcome: Sendable {
        case ignored
        case transitioned
        case finished(GaplessPlaybackSource?, String?)
    }

    private enum DecodeCompletionOutcome: Sendable {
        case suppressed
        case awaitingBoundary
        case transitioned
        case finished(GaplessPlaybackSource?, String?)
    }

    private let playbackPolicy: GaplessPlaybackPolicy
    private let coordinator: GaplessPlaybackCoordinator
    private let outputGraphFactory: (Double, Int) throws -> PCMOutputControlling
    private let playbackQueue: DispatchQueue
    private var preparation: PlaybackOperation?
    private var nextPreparation: PlaybackOperation?
    // Owned by playbackQueue. Pause keeps the decoder and its scheduled buffers.
    // A seek, replacement or lost output graph needs a fresh pipeline.
    private var pipeline: PlaybackOperation?
    private var pausedClockReaders: [CheckedContinuation<TimeInterval, Error>] = []
    private let playbackQueueSpecificKey = DispatchSpecificKey<Void>()
    private let stateStore = LockedValue(PlaybackState())
    private let snapshotStore = LockedValue(PlaybackSnapshot())
    private let callbackConfiguration = LockedValue(CallbackConfiguration())

    public init(
        playbackPolicy: GaplessPlaybackPolicy = .init(),
        cacheDirectory: URL? = nil,
        cacheMode: GaplessCacheMode = .enabled,
        retryPolicy: GaplessHTTPRetryPolicy = .init()
    ) {
        let playbackQueue = DispatchQueue(label: "GaplessMP3Player.playback", qos: .userInitiated)
        let resolvedCacheDirectory = cacheDirectory
            ?? FileManager.default.temporaryDirectory.appendingPathComponent("GaplessMP3PlayerCache", isDirectory: true)
        let cacheStore = SourceCacheStore(cacheDirectory: resolvedCacheDirectory, fileManager: .default)
        cacheStore.wipeCacheDirectory()
        self.playbackPolicy = playbackPolicy
        self.coordinator = GaplessPlaybackCoordinator(
            sourceManager: MP3SourceManager(
                cacheDirectory: resolvedCacheDirectory,
                cacheMode: cacheMode,
                retryPolicy: retryPolicy
            )
        )
        self.playbackQueue = playbackQueue
        self.outputGraphFactory = { [playbackQueue] sampleRate, channelCount in
            try PCMOutputGraph(sampleRate: sampleRate, channelCount: channelCount, ownerQueue: playbackQueue)
        }
        playbackQueue.setSpecific(key: playbackQueueSpecificKey, value: ())
    }

    init(
        playbackPolicy: GaplessPlaybackPolicy = .init(),
        sourceManager: MP3SourceManager,
        outputGraphFactory: ((Double, Int) throws -> PCMOutputControlling)? = nil
    ) {
        let playbackQueue = DispatchQueue(label: "GaplessMP3Player.playback", qos: .userInitiated)
        self.playbackPolicy = playbackPolicy
        self.coordinator = GaplessPlaybackCoordinator(sourceManager: sourceManager)
        self.playbackQueue = playbackQueue
        self.outputGraphFactory = outputGraphFactory ?? { [playbackQueue] sampleRate, channelCount in
            try PCMOutputGraph(sampleRate: sampleRate, channelCount: channelCount, ownerQueue: playbackQueue)
        }
        playbackQueue.setSpecific(key: playbackQueueSpecificKey, value: ())
    }

    public var callbackQueue: DispatchQueue? {
        get { callbackConfiguration.get().callbackQueue }
        set { callbackConfiguration.withValue { $0.callbackQueue = newValue } }
    }

    public var runtimeEventHandler: (@Sendable (GaplessRuntimeEvent) -> Void)? {
        get { callbackConfiguration.get().runtimeEventHandler }
        set { callbackConfiguration.withValue { $0.runtimeEventHandler = newValue } }
    }

    public var httpLogHandler: (@Sendable (GaplessHTTPLogEvent) -> Void)? {
        get { callbackConfiguration.get().httpLogHandler }
        set { callbackConfiguration.withValue { $0.httpLogHandler = newValue } }
    }

    public var sessionID: String? {
        get { callbackConfiguration.get().sessionID }
        set { callbackConfiguration.withValue { $0.sessionID = newValue } }
    }

    public func prepare(current: GaplessPlaybackSource, next: GaplessPlaybackSource?) async throws {
        try await prepare(current: current, next: next, eventHandler: nil)
    }

    public func prepare(
        current: GaplessPlaybackSource,
        next: GaplessPlaybackSource?,
        eventHandler: (@Sendable (GaplessPreparationEvent) -> Void)?
    ) async throws {
        let operation = PlaybackOperation()
        await performOnPlaybackQueue {
            self.stopOutputGraphOnPlaybackQueue()
            self.preparation = operation
            self.stateStore.withValue { state in
                state.currentSource = current
                state.nextSource = next
                state.activePipelineSessionID = nil
                state.playbackPhase = .preparing
                state.requestedStartTime = 0
                state.publicTimelineOffset = 0
                state.pendingTrackTransition = nil
                state.coordinatorTransitionPromotionNeeded = false
                state.latestPreparationReport = nil
                state.lastPlaybackFailure = nil
                state.suppressPlaybackFinishedEvent = false
                state.scheduledTrackBoundaries = []
            }
            self.refreshSnapshotOnPlaybackQueue(absoluteTimelineTime: 0)
        }

        do {
            await coordinator.setRuntimeEventHandler(makeRuntimeEventBridge())
            await coordinator.setHTTPLogHandler(makeHTTPLogBridge())
            let report = try await coordinator.prepare(current: current, next: next, operation: operation, eventHandler: eventHandler)
            try await performOnPlaybackQueue {
                try operation.checkCancellation()
                let outputGraph = try self.outputGraphFactory(report.sampleRate, report.outputChannelCount)
                self.restartWhenSystemStopsEngine(of: outputGraph)
                outputGraph.volume = self.stateStore.get().volume
                outputGraph.applyAudioAdjustmentConfiguration(
                    self.stateStore.get().audioAdjustmentConfiguration,
                    animated: false
                )
                self.stateStore.withValue { state in
                    state.outputGraph = outputGraph
                    state.currentSource = report.current.source
                    state.nextSource = report.next?.source
                    state.playbackPhase = .paused
                    state.requestedStartTime = 0
                    state.publicTimelineOffset = 0
                    state.pendingTrackTransition = nil
                    state.coordinatorTransitionPromotionNeeded = false
                    state.latestPreparationReport = report
                    state.lastPlaybackFailure = nil
                    state.scheduledTrackBoundaries = []
                }
                self.refreshSnapshotOnPlaybackQueue(absoluteTimelineTime: 0)
            }
        } catch {
            let failure = GaplessPlaybackFailure.make(from: error)
            await performOnPlaybackQueue {
                guard !operation.isCancelled else { return }
                self.stateStore.withValue { state in
                    if let failure {
                        state.playbackPhase = .failed
                        state.lastPlaybackFailure = failure
                    }
                }
                self.refreshSnapshotOnPlaybackQueue(absoluteTimelineTime: 0)
            }
            throw error
        }
    }

    @discardableResult
    public func play() -> Bool {
        guard latestPreparationReport != nil else { return false }

        playbackQueue.async { [weak self] in
            guard let self else { return }
            self.playOnPlaybackQueue()
        }
        return true
    }

    public func pause() {
        playbackQueue.async { [weak self] in
            guard let self else { return }
            self.pauseOnPlaybackQueue()
        }
    }

    public func stop() async {
        await withCheckedContinuation { continuation in
            enqueueStop { continuation.resume() }
        }
    }

    // Queue the reset before the backend accepts another Play. Only the
    // cleanup of the invalidated decoder can run out of order.
    func enqueueStop(completion: @escaping @Sendable () -> Void = {}) {
        playbackQueue.async {
            self.resetToStoppedOnPlaybackQueue(suppressPlaybackFinishedEvent: true)
            Task { [coordinator = self.coordinator] in
                await coordinator.stopCancelledPlayback()
                completion()
            }
        }
    }

    public func teardown() async {
        await performOnPlaybackQueue {
            self.resetToStoppedOnPlaybackQueue(suppressPlaybackFinishedEvent: true)
        }

        await coordinator.teardown()
    }

    public func seek(to time: TimeInterval) async throws {
        try await performOnPlaybackQueue {
            _ = self.applyPendingTrackTransitionIfNeededOnPlaybackQueue()
            let state = self.stateStore.get()
            guard let duration = state.latestPreparationReport?.current.trimmedDuration else {
                throw GaplessMP3PlayerError.sourceNotPrepared
            }
            try self.resetPipelineOnPlaybackQueue(at: max(0, min(time, duration)), play: state.playbackPhase == .playing)
        }
        await promoteCoordinatorTransitionIfNeeded()
        await coordinator.stopCancelledPlayback()
    }

    public func setNext(_ source: GaplessPlaybackSource?) async throws {
        let operation = PlaybackOperation()
        let previous = await performOnPlaybackQueue {
            self.refreshSnapshotOnPlaybackQueue()
            self.nextPreparation?.cancel()
            self.nextPreparation = operation
            return self.stateStore.get().nextSource
        }
        await promoteCoordinatorTransitionIfNeeded()
        // Stop scheduling the removed track before waiting on its replacement's network request.
        if let previous, let source, previous != source {
            try await updateNext(nil, operation: operation)
        }
        try await updateNext(source, operation: operation)
    }

    private func updateNext(_ source: GaplessPlaybackSource?, operation: PlaybackOperation) async throws {
        let report = try await coordinator.setNext(source, operation: operation)
        try await performOnPlaybackQueue {
            try operation.checkCancellation()
            let state = self.stateStore.get()
            guard state.currentSource == report.current.source else { throw CancellationError() }
            self.stateStore.withValue {
                $0.nextSource = report.next?.source
                $0.latestPreparationReport = report
            }

            // The final buffer commits either a handoff or the end of the queue.
            // Earlier edits can use normal preloading without disturbing playback.
            if state.nextSource != source && !state.scheduledTrackBoundaries.isEmpty {
                let position = max(0, self.absoluteTimelineTimeOnPlaybackQueue() - state.publicTimelineOffset)
                try self.resetPipelineOnPlaybackQueue(at: position, play: state.playbackPhase == .playing)
            } else {
                self.refreshSnapshotOnPlaybackQueue()
            }
        }
        await coordinator.stopCancelledPlayback()
    }

    public var currentTime: TimeInterval {
        presentedSnapshot().currentTime
    }

    public var duration: TimeInterval? {
        presentedSnapshot().duration
    }

    public var isPlaying: Bool {
        presentedSnapshot().isPlaying
    }

    public var playbackPhase: GaplessPlaybackPhase {
        presentedSnapshot().playbackPhase
    }

    public var latestPreparationReport: GaplessPreparationReport? {
        presentedSnapshot().latestPreparationReport
    }

    public var volume: Float {
        get {
            stateStore.get().volume
        }
        set {
            playbackQueue.async { [weak self] in
                guard let self else { return }
                self.stateStore.withValue { state in
                    state.volume = newValue
                    state.outputGraph?.volume = newValue
                }
            }
        }
    }

    var audioAdjustmentConfiguration: AudioAdjustmentConfiguration {
        stateStore.get().audioAdjustmentConfiguration
    }

    func setAudioAdjustmentConfiguration(_ configuration: AudioAdjustmentConfiguration) {
        playbackQueue.async { [weak self] in
            guard let self else { return }
            let outputGraph = self.stateStore.withValue { state in
                state.audioAdjustmentConfiguration = configuration
                return state.outputGraph
            }
            outputGraph?.applyAudioAdjustmentConfiguration(configuration, animated: true)
        }
    }

    public func status() async -> GaplessMP3PlayerStatus {
        let queueSnapshot = await performOnPlaybackQueue {
            let absoluteTimelineTime = self.absoluteTimelineTimeOnPlaybackQueue()
            self.refreshSnapshotOnPlaybackQueue(absoluteTimelineTime: absoluteTimelineTime)
            return (
                current: self.stateStore.get().currentSource,
                next: self.stateStore.get().nextSource,
                absoluteTimelineTime: absoluteTimelineTime
            )
        }

        await promoteCoordinatorTransitionIfNeeded()
        let runtimeStatus = await coordinator.status(
            current: queueSnapshot.current,
            next: queueSnapshot.next,
            currentTime: queueSnapshot.absoluteTimelineTime
        )
        let snapshot = presentedSnapshot()
        return GaplessMP3PlayerStatus(
            currentTime: snapshot.currentTime,
            duration: snapshot.duration,
            playbackPhase: snapshot.playbackPhase,
            isPlaying: snapshot.isPlaying,
            isReadyToPlay: runtimeStatus.isReadyToPlay,
            bufferedDuration: runtimeStatus.scheduledThroughTime,
            transitionTime: snapshot.latestPreparationReport?.next.map { _ in
                max((snapshot.latestPreparationReport?.current.trimmedDuration ?? 0) - snapshot.currentTime, 0)
            },
            currentSource: snapshot.currentSource,
            nextSource: snapshot.nextSource,
            currentSourceDownload: runtimeStatus.currentSourceDownload,
            nextSourceDownload: runtimeStatus.nextSourceDownload,
            playbackFailure: runtimeStatus.playbackFailure ?? snapshot.playbackFailure
        )
    }

    private func startPipeline(_ operation: PlaybackOperation, at startTime: TimeInterval, sessionID: String?) async {
        guard !operation.isCancelled else { return }
        await promoteCoordinatorTransitionIfNeeded()
        await coordinator.setRuntimeEventHandler(makeRuntimeEventBridge(sessionID: sessionID))
        await coordinator.setHTTPLogHandler(makeHTTPLogBridge(sessionID: sessionID))

        do {
            try await coordinator.startPlayback(
                pipeline: operation,
                startTime: startTime,
                playbackPolicy: playbackPolicy,
                scheduleChunk: { [weak self] scheduledChunk in
                    guard let self else { throw CancellationError() }
                    try await self.scheduleChunkOnPlaybackQueue(scheduledChunk, operation: operation, sessionID: sessionID)
                },
                currentTimeProvider: { [weak self] in
                    guard let self else { throw CancellationError() }
                    return try await self.currentAbsoluteTimelineTimeOnPlaybackQueue(operation)
                },
                trackTransitionScheduled: { [weak self] report, boundaryTime in
                    guard let self else { return }
                    await self.recordPendingTransition(operation, report: report, boundaryTime: boundaryTime)
                },
                playbackFinished: { [weak self] in
                    guard let self else { return }
                    await self.handlePlaybackFinished(operation, sessionID: sessionID)
                },
                playbackFailed: { [weak self] error in
                    guard let self else { return }
                    await self.handlePlaybackFailure(error, operation: operation, sessionID: sessionID)
                }
            )
        } catch {
            await handlePlaybackFailure(error, operation: operation, sessionID: sessionID)
        }
    }

    private func playOnPlaybackQueue() {
        dispatchPrecondition(condition: .onQueue(playbackQueue))
        _ = applyPendingTrackTransitionIfNeededOnPlaybackQueue()

        guard stateStore.get().latestPreparationReport != nil else { return }
        // iOS can stop the engine while we still count as playing (a phone
        // call, a route change) and drop the queued audio with it. Nudging the
        // graph would leave that silence in place, so restart from here.
        if stateStore.get().playbackPhase == .playing,
           stateStore.get().outputGraph?.isEngineRunning == false {
            restartOutputAtCurrentPositionOnPlaybackQueue(reason: "play")
            return
        }

        // Both a duplicate Play and a resume of buffered audio keep the live
        // timeline. Resetting here would discard the buffer and reopen the MP3
        // at an estimated byte offset on every tap.
        let phase = stateStore.get().playbackPhase
        if phase == .playing || (phase == .paused && pipeline != nil) {
            do {
                try stateStore.withValue { state in
                    try state.outputGraph?.requestPlay()
                    state.playbackPhase = .playing
                }
            } catch {
                handlePlaybackFailureOnPlaybackQueue(error)
                return
            }
            wakeClockReadersOnPlaybackQueue()
            refreshSnapshotOnPlaybackQueue()
            return
        }

        do {
            try resetPipelineOnPlaybackQueue(at: stateStore.get().requestedStartTime, play: true)
        } catch {
            handlePlaybackFailureOnPlaybackQueue(error)
        }
    }

    // Reset and decide whether to restart in one queue turn. A later command
    // can invalidate this decoder without an old seek restarting it again.
    private func resetPipelineOnPlaybackQueue(at startTime: TimeInterval, play: Bool) throws {
        invalidatePipelineOnPlaybackQueue()
        let sessionID = self.sessionID
        try stateStore.withValue { state in
            state.requestedStartTime = startTime
            state.publicTimelineOffset = 0
            state.lastPlaybackFailure = nil
            state.activePipelineSessionID = play ? sessionID : nil
            try state.outputGraph?.reset(timelineOffset: startTime, startEngine: play)
            if play {
                try state.outputGraph?.requestPlay()
                state.playbackPhase = .playing
            }
        }
        refreshSnapshotOnPlaybackQueue(absoluteTimelineTime: startTime)
        guard play else { return }

        let operation = PlaybackOperation()
        pipeline = operation
        Task { [weak self] in
            await self?.startPipeline(operation, at: startTime, sessionID: sessionID)
        }
    }

    /// Routes the graph's "iOS stopped the engine" signal here, ignoring it
    /// once a newer graph replaced this one.
    private func restartWhenSystemStopsEngine(of outputGraph: PCMOutputControlling) {
        dispatchPrecondition(condition: .onQueue(playbackQueue))
        outputGraph.onEngineStoppedBySystem = { [weak self, weak outputGraph] in
            guard let self else { return }
            self.playbackQueue.async { [weak self, weak outputGraph] in
                guard let self, let outputGraph,
                      self.stateStore.get().outputGraph === outputGraph else { return }
                if self.stateStore.get().playbackPhase == .paused {
                    self.invalidatePipelineOnPlaybackQueue()
                    return
                }
                self.restartOutputAtCurrentPositionOnPlaybackQueue(reason: "engineStoppedBySystem")
            }
        }
    }

    /// The engine stopped underneath playback and its queued audio is gone.
    /// Seek to the current position to rebuild the decoder and output buffers.
    private func restartOutputAtCurrentPositionOnPlaybackQueue(reason: String) {
        dispatchPrecondition(condition: .onQueue(playbackQueue))
        guard stateStore.get().playbackPhase == .playing else { return }

        let absoluteTimelineTime = absoluteTimelineTimeOnPlaybackQueue()
        _ = applyPendingTrackTransitionIfNeededOnPlaybackQueue(absoluteTimelineTime: absoluteTimelineTime)
        let position = max(absoluteTimelineTime - stateStore.get().publicTimelineOffset, 0)
        playerLifecycleLog.notice(
            "restarting",
            "output after engine stop",
            playbackLogField("reason", reason),
            playbackLogDurationField("time", position)
        )

        do {
            try resetPipelineOnPlaybackQueue(at: position, play: true)
        } catch {
            handlePlaybackFailureOnPlaybackQueue(error)
        }
    }

    private func pauseOnPlaybackQueue() {
        dispatchPrecondition(condition: .onQueue(playbackQueue))
        // Preparation always finishes paused. Only the backend decides whether to start.
        guard stateStore.get().playbackPhase == .playing else { return }
        let absoluteTimelineTime = absoluteTimelineTimeOnPlaybackQueue()
        _ = applyPendingTrackTransitionIfNeededOnPlaybackQueue(absoluteTimelineTime: absoluteTimelineTime)
        stateStore.withValue { state in
            state.outputGraph?.pause()
            state.playbackPhase = .paused
            state.requestedStartTime = max(absoluteTimelineTime - state.publicTimelineOffset, 0)
        }
        refreshSnapshotOnPlaybackQueue(absoluteTimelineTime: absoluteTimelineTime)
    }

    private func invalidatePipelineOnPlaybackQueue() {
        dispatchPrecondition(condition: .onQueue(playbackQueue))
        pipeline?.cancel()
        pipeline = nil
        stateStore.withValue {
            $0.scheduledTrackBoundaries = []
            $0.pendingTrackTransition = nil
        }
        for reader in pausedClockReaders { reader.resume(throwing: CancellationError()) }
        pausedClockReaders.removeAll()
    }

    private func resetToStoppedOnPlaybackQueue(suppressPlaybackFinishedEvent: Bool) {
        dispatchPrecondition(condition: .onQueue(playbackQueue))
        stopOutputGraphOnPlaybackQueue()
        stateStore.withValue { state in
            state.currentSource = nil
            state.nextSource = nil
            state.activePipelineSessionID = nil
            state.playbackPhase = .stopped
            state.requestedStartTime = 0
            state.publicTimelineOffset = 0
            state.pendingTrackTransition = nil
            state.coordinatorTransitionPromotionNeeded = false
            state.latestPreparationReport = nil
            state.lastPlaybackFailure = nil
            state.suppressPlaybackFinishedEvent = suppressPlaybackFinishedEvent
            state.scheduledTrackBoundaries = []
        }
        refreshSnapshotOnPlaybackQueue(absoluteTimelineTime: 0)
    }

    private func stopOutputGraphOnPlaybackQueue() {
        dispatchPrecondition(condition: .onQueue(playbackQueue))
        nextPreparation?.cancel()
        nextPreparation = nil
        preparation?.cancel()
        preparation = nil
        invalidatePipelineOnPlaybackQueue()
        stateStore.withValue { state in
            state.outputGraph?.pause()
            state.outputGraph = nil
        }
    }

    private func absoluteTimelineTimeOnPlaybackQueue() -> TimeInterval {
        dispatchPrecondition(condition: .onQueue(playbackQueue))
        let state = stateStore.get()
        // Once paused, requestedStartTime is the clock authority. AVAudioPlayerNode can
        // later report queued boundary time, which makes Media Center think the track ended.
        guard state.playbackPhase == .playing else {
            return state.publicTimelineOffset + state.requestedStartTime
        }
        return state.outputGraph?.currentTime() ?? (state.publicTimelineOffset + state.requestedStartTime)
    }

    private func applyPendingTrackTransitionIfNeededOnPlaybackQueue(absoluteTimelineTime: TimeInterval? = nil) -> Bool {
        dispatchPrecondition(condition: .onQueue(playbackQueue))
        guard let pendingTrackTransition = stateStore.get().pendingTrackTransition else { return false }
        let absoluteTimelineTime = absoluteTimelineTime ?? absoluteTimelineTimeOnPlaybackQueue()
        guard absoluteTimelineTime >= pendingTrackTransition.boundaryTime else { return false }
        nextPreparation?.cancel()

        stateStore.withValue { state in
            let previousSource = state.currentSource
            if let firstBoundary = state.scheduledTrackBoundaries.first,
               firstBoundary.sourceID == previousSource?.id {
                state.scheduledTrackBoundaries.removeFirst()
            }
            state.publicTimelineOffset = pendingTrackTransition.boundaryTime
            state.currentSource = pendingTrackTransition.report.current.source
            state.nextSource = pendingTrackTransition.report.next?.source
            state.playbackPhase = (state.outputGraph?.isPlaying ?? false) ? .playing : .paused
            state.latestPreparationReport = pendingTrackTransition.report
            state.requestedStartTime = max(absoluteTimelineTime - pendingTrackTransition.boundaryTime, 0)
            state.pendingTrackTransition = nil
            state.coordinatorTransitionPromotionNeeded = true
            self.deliverRuntimeEvent(
                .trackTransitioned(
                    previous: previousSource,
                    current: state.currentSource,
                    sessionID: state.activePipelineSessionID
                )
            )
        }
        return true
    }

    private func refreshSnapshotOnPlaybackQueue(absoluteTimelineTime: TimeInterval? = nil) {
        dispatchPrecondition(condition: .onQueue(playbackQueue))
        let absoluteTimelineTime = absoluteTimelineTime ?? absoluteTimelineTimeOnPlaybackQueue()
        _ = applyPendingTrackTransitionIfNeededOnPlaybackQueue(absoluteTimelineTime: absoluteTimelineTime)

        let state = stateStore.get()
        snapshotStore.withValue { snapshot in
            snapshot.currentTime = max(absoluteTimelineTime - state.publicTimelineOffset, 0)
            snapshot.sampledAtUptime = ProcessInfo.processInfo.systemUptime
            snapshot.duration = state.latestPreparationReport?.current.trimmedDuration
            snapshot.isPlaying = state.outputGraph?.isPlaying ?? false
            snapshot.playbackPhase = state.playbackPhase
            snapshot.latestPreparationReport = state.latestPreparationReport
            snapshot.currentSource = state.currentSource
            snapshot.nextSource = state.nextSource
            snapshot.publicTimelineOffset = state.publicTimelineOffset
            snapshot.pendingTrackTransition = state.pendingTrackTransition
            snapshot.requestedStartTime = state.requestedStartTime
            snapshot.playbackFailure = state.lastPlaybackFailure
        }
    }

    private func presentedSnapshot() -> PresentedSnapshot {
        let rawSnapshot = snapshotStore.get()
        var currentTime = rawSnapshot.currentTime
        if rawSnapshot.isPlaying {
            currentTime += max(ProcessInfo.processInfo.systemUptime - rawSnapshot.sampledAtUptime, 0)
        }

        var latestPreparationReport = rawSnapshot.latestPreparationReport
        var currentSource = rawSnapshot.currentSource
        var nextSource = rawSnapshot.nextSource
        var duration = rawSnapshot.duration

        if let pendingTrackTransition = rawSnapshot.pendingTrackTransition {
            let absoluteTimelineTime = currentTime + rawSnapshot.publicTimelineOffset
            if absoluteTimelineTime >= pendingTrackTransition.boundaryTime {
                latestPreparationReport = pendingTrackTransition.report
                currentSource = pendingTrackTransition.report.current.source
                nextSource = pendingTrackTransition.report.next?.source
                duration = pendingTrackTransition.report.current.trimmedDuration
                currentTime = max(absoluteTimelineTime - pendingTrackTransition.boundaryTime, 0)
            }
        }

        if let duration {
            currentTime = min(max(currentTime, 0), duration)
        } else {
            currentTime = max(currentTime, 0)
        }

        return PresentedSnapshot(
            currentTime: currentTime,
            duration: duration,
            isPlaying: rawSnapshot.isPlaying,
            playbackPhase: rawSnapshot.playbackPhase,
            latestPreparationReport: latestPreparationReport,
            currentSource: currentSource,
            nextSource: nextSource,
            playbackFailure: rawSnapshot.playbackFailure
        )
    }

    private func promoteCoordinatorTransitionIfNeeded() async {
        let shouldPromote = await performOnPlaybackQueue {
            let shouldPromote = self.stateStore.get().coordinatorTransitionPromotionNeeded
            if shouldPromote {
                self.stateStore.withValue { $0.coordinatorTransitionPromotionNeeded = false }
            }
            return shouldPromote
        }

        guard shouldPromote else { return }
        await coordinator.promotePendingTransition()
    }

    private func scheduleChunkOnPlaybackQueue(
        _ scheduledChunk: ScheduledProducerChunk,
        operation: PlaybackOperation,
        sessionID explicitSessionID: String?
    ) async throws {
        try await performOnPlaybackQueue { [self] in
            try operation.checkCancellation()
            guard let outputGraph = self.stateStore.get().outputGraph else {
                throw GaplessMP3PlayerError.sourceNotPrepared
            }
            let boundary: ScheduledTrackBoundary?
            let playedBackCallback: (@Sendable () -> Void)?
            if scheduledChunk.isTerminalChunk {
                let scheduledBoundary = ScheduledTrackBoundary(callbackID: UUID(), sourceID: scheduledChunk.sourceID)
                self.stateStore.withValue { state in
                    state.scheduledTrackBoundaries.append(scheduledBoundary)
                }
                playerLifecycleLog.debug(
                    "scheduled",
                    "track boundary callback",
                    playbackLogField("src", scheduledChunk.sourceID),
                    playbackLogField("sess", explicitSessionID)
                )
                boundary = scheduledBoundary
                playedBackCallback = { [weak self] in
                    guard let self else { return }
                    let outcome = self.handleTrackBoundaryPlayedBackOnPlaybackQueue(
                        callbackID: scheduledBoundary.callbackID,
                        sourceID: scheduledChunk.sourceID,
                        sessionID: explicitSessionID
                    )
                    if case .transitioned = outcome {
                        Task { [weak self] in
                            await self?.promoteCoordinatorTransitionIfNeeded()
                        }
                    }
                }
            } else {
                boundary = nil
                playedBackCallback = nil
            }

            do {
                try outputGraph.schedule(scheduledChunk.chunk, playedBack: playedBackCallback)
            } catch {
                if let boundary {
                    self.stateStore.withValue { state in
                        state.scheduledTrackBoundaries.removeAll { $0.callbackID == boundary.callbackID }
                    }
                }
                throw error
            }
            self.refreshSnapshotOnPlaybackQueue()
        }
    }

    // Once buffered, both the decoder and the next-track preloader poll the
    // playhead. Park them while paused instead of waking every 50 ms.
    private func currentAbsoluteTimelineTimeOnPlaybackQueue(_ operation: PlaybackOperation) async throws -> TimeInterval {
        try await withCheckedThrowingContinuation { continuation in
            playbackQueue.async {
                if operation.isCancelled {
                    continuation.resume(throwing: CancellationError())
                } else if self.stateStore.get().playbackPhase == .paused {
                    self.pausedClockReaders.append(continuation)
                } else {
                    let time = self.absoluteTimelineTimeOnPlaybackQueue()
                    self.refreshSnapshotOnPlaybackQueue(absoluteTimelineTime: time)
                    continuation.resume(returning: time)
                }
            }
        }
    }

    private func wakeClockReadersOnPlaybackQueue() {
        guard !pausedClockReaders.isEmpty else { return }
        let time = absoluteTimelineTimeOnPlaybackQueue()
        for reader in pausedClockReaders { reader.resume(returning: time) }
        pausedClockReaders.removeAll()
    }

    private func recordPendingTransition(_ operation: PlaybackOperation, report: GaplessPreparationReport, boundaryTime: TimeInterval) async {
        await performOnPlaybackQueue {
            guard !operation.isCancelled else { return }
            self.stateStore.withValue {
                $0.pendingTrackTransition = PendingTrackTransition(report: report, boundaryTime: boundaryTime)
            }
            playerLifecycleLog.debug(
                "scheduled",
                "pending transition",
                playbackLogField("src", report.current.source.id),
                playbackLogDurationField("boundary", boundaryTime)
            )
            self.refreshSnapshotOnPlaybackQueue()
        }
    }

    private func handlePlaybackFinished(_ operation: PlaybackOperation? = nil, sessionID explicitSessionID: String? = nil) async {
        let outcome = await performOnPlaybackQueue {
            guard operation?.isCancelled != true else { return DecodeCompletionOutcome.suppressed }
            let sessionID = explicitSessionID ?? self.stateStore.get().activePipelineSessionID
            let currentSourceID = self.stateStore.get().currentSource?.id
            self.stateStore.withValue {
                $0.outputGraph?.markDecodeFinished()
            }
            playerLifecycleLog.debug(
                "completed",
                "decode",
                playbackLogField("src", currentSourceID),
                playbackLogField("sess", sessionID)
            )

            if self.stateStore.get().suppressPlaybackFinishedEvent {
                self.refreshSnapshotOnPlaybackQueue()
                return DecodeCompletionOutcome.suppressed
            }

            if self.stateStore.get().scheduledTrackBoundaries.first?.sourceID == currentSourceID {
                self.refreshSnapshotOnPlaybackQueue()
                return DecodeCompletionOutcome.awaitingBoundary
            }

            if let boundaryTime = self.stateStore.get().pendingTrackTransition?.boundaryTime,
               self.applyPendingTrackTransitionIfNeededOnPlaybackQueue(absoluteTimelineTime: boundaryTime) {
                playerLifecycleLog.warn(
                    "fallback",
                    "decode completion forced transition",
                    playbackLogField("src", currentSourceID),
                    playbackLogField("sess", sessionID)
                )
                self.refreshSnapshotOnPlaybackQueue(absoluteTimelineTime: boundaryTime)
                return DecodeCompletionOutcome.transitioned
            }

            let lastSource = self.stateStore.get().currentSource
            self.stateStore.withValue {
                $0.outputGraph?.pause()
                $0.playbackPhase = .stopped
                $0.activePipelineSessionID = nil
            }
            self.refreshSnapshotOnPlaybackQueue()
            return DecodeCompletionOutcome.finished(lastSource, sessionID)
        }

        switch outcome {
        case .transitioned:
            await promoteCoordinatorTransitionIfNeeded()
        case let .finished(lastSource, sessionID):
            playerLifecycleLog.debug(
                "dispatched",
                "playback finished",
                playbackLogField("src", lastSource?.id),
                playbackLogField("sess", sessionID)
            )
            deliverRuntimeEvent(.playbackFinished(last: lastSource, sessionID: sessionID))
        case .suppressed, .awaitingBoundary:
            break
        }
    }

    private func handlePlaybackFailure(_ error: Error, operation: PlaybackOperation? = nil, sessionID: String? = nil) async {
        await performOnPlaybackQueue {
            guard operation?.isCancelled != true else { return }
            self.handlePlaybackFailureOnPlaybackQueue(error, sessionID: sessionID)
        }
    }

    private func handlePlaybackFailureOnPlaybackQueue(_ error: Error, sessionID explicitSessionID: String? = nil) {
        dispatchPrecondition(condition: .onQueue(playbackQueue))
        guard let failure = GaplessPlaybackFailure.make(from: error) else { return }
        let position = absoluteTimelineTimeOnPlaybackQueue()
        invalidatePipelineOnPlaybackQueue()
        let sessionID = explicitSessionID ?? stateStore.get().activePipelineSessionID
        stateStore.withValue {
            $0.outputGraph?.pause()
            $0.requestedStartTime = max(position - $0.publicTimelineOffset, 0)
            $0.playbackPhase = .failed
            $0.lastPlaybackFailure = failure
            $0.activePipelineSessionID = nil
        }
        refreshSnapshotOnPlaybackQueue()
        dispatchPlaybackFailure(failure, sessionID: sessionID)
    }

    private func dispatchPlaybackFailure(_ failure: GaplessPlaybackFailure, sessionID: String?) {
        playerLifecycleLog.error(
            "dispatched",
            "playback failure",
            playbackLogField("sess", sessionID),
            playbackLogErrorField(failure.errorDescription ?? failure.message)
        )
        deliverRuntimeEvent(.playbackFailed(failure, sessionID: sessionID))
    }

    private func handleTrackBoundaryPlayedBackOnPlaybackQueue(
        callbackID: UUID,
        sourceID: String,
        sessionID explicitSessionID: String?
    ) -> TrackBoundaryOutcome {
        dispatchPrecondition(condition: .onQueue(playbackQueue))
        let sessionID = explicitSessionID ?? stateStore.get().activePipelineSessionID

        guard let boundaryIndex = stateStore.get().scheduledTrackBoundaries.firstIndex(where: { $0.callbackID == callbackID }) else {
            playerLifecycleLog.debug(
                "ignored",
                "stale track boundary callback",
                playbackLogField("src", sourceID),
                playbackLogField("sess", sessionID)
            )
            return .ignored
        }

        if boundaryIndex != 0 {
            _ = stateStore.withValue { state in
                state.scheduledTrackBoundaries.remove(at: boundaryIndex)
            }
            playerLifecycleLog.warn(
                "ignored",
                "out-of-order track boundary callback",
                playbackLogField("src", sourceID),
                playbackLogField("sess", sessionID)
            )
            return .ignored
        }

        guard stateStore.get().activePipelineSessionID == sessionID,
              stateStore.get().currentSource?.id == sourceID else {
            _ = stateStore.withValue { state in
                state.scheduledTrackBoundaries.removeFirst()
            }
            playerLifecycleLog.debug(
                "ignored",
                "invalidated track boundary callback",
                playbackLogField("src", sourceID),
                playbackLogField("sess", sessionID)
            )
            return .ignored
        }

        _ = stateStore.withValue { state in
            state.scheduledTrackBoundaries.removeFirst()
        }
        playerLifecycleLog.debug(
            "fired",
            "track boundary callback",
            playbackLogField("src", sourceID),
            playbackLogField("sess", sessionID)
        )

        if let boundaryTime = stateStore.get().pendingTrackTransition?.boundaryTime,
           applyPendingTrackTransitionIfNeededOnPlaybackQueue(absoluteTimelineTime: boundaryTime) {
            playerLifecycleLog.debug(
                "applied",
                "track boundary transition",
                playbackLogField("src", sourceID),
                playbackLogField("sess", sessionID)
            )
            refreshSnapshotOnPlaybackQueue(absoluteTimelineTime: boundaryTime)
            return .transitioned
        }

        let lastSource = stateStore.get().currentSource
        stateStore.withValue {
            $0.outputGraph?.pause()
            $0.playbackPhase = .stopped
            $0.activePipelineSessionID = nil
        }
        refreshSnapshotOnPlaybackQueue()
        playerLifecycleLog.debug(
            "dispatched",
            "track boundary finished playback",
            playbackLogField("src", sourceID),
            playbackLogField("sess", sessionID)
        )
        deliverRuntimeEvent(.playbackFinished(last: lastSource, sessionID: sessionID))
        return .finished(lastSource, sessionID)
    }

    private func makeRuntimeEventBridge(sessionID: String? = nil) -> (@Sendable (GaplessRuntimeEvent) -> Void)? {
        { [weak self] event in
            self?.deliverRuntimeEvent(event.withSessionID(sessionID))
        }
    }

    private func makeHTTPLogBridge(sessionID: String? = nil) -> (@Sendable (GaplessHTTPLogEvent) -> Void)? {
        { [weak self] event in
            var event = event
            event.sessionID = sessionID
            self?.deliverHTTPLogEvent(event)
        }
    }

    private func deliverRuntimeEvent(_ event: GaplessRuntimeEvent) {
        let configuration = callbackConfiguration.get()
        guard let handler = configuration.runtimeEventHandler else { return }
        (configuration.callbackQueue ?? playbackQueue).async {
            handler(event)
        }
    }

    private func deliverHTTPLogEvent(_ event: GaplessHTTPLogEvent) {
        let configuration = callbackConfiguration.get()
        guard let handler = configuration.httpLogHandler else { return }
        (configuration.callbackQueue ?? playbackQueue).async {
            handler(event)
        }
    }

    private func performOnPlaybackQueue<T>(_ operation: @escaping @Sendable () -> T) async -> T {
        await withCheckedContinuation { continuation in
            playbackQueue.async {
                continuation.resume(returning: operation())
            }
        }
    }

    private func performOnPlaybackQueue<T>(_ operation: @escaping @Sendable () throws -> T) async throws -> T {
        try await withCheckedThrowingContinuation { continuation in
            playbackQueue.async {
                do {
                    continuation.resume(returning: try operation())
                } catch {
                    continuation.resume(throwing: error)
                }
            }
        }
    }
}

extension GaplessMP3Player {
    func testingSeedState(
        currentSource: GaplessPlaybackSource?,
        nextSource: GaplessPlaybackSource?,
        playbackPhase: GaplessPlaybackPhase,
        latestPreparationReport: GaplessPreparationReport?,
        pendingTransitionReport: GaplessPreparationReport? = nil,
        pendingTransitionBoundaryTime: TimeInterval? = nil,
        requestedStartTime: TimeInterval = 0,
        publicTimelineOffset: TimeInterval = 0,
        outputGraph: PCMOutputControlling? = nil,
        suppressPlaybackFinishedEvent: Bool = false,
        activePipelineSessionID: String? = nil
    ) async {
        await performOnPlaybackQueue {
            if let outputGraph { self.restartWhenSystemStopsEngine(of: outputGraph) }
            self.stateStore.withValue { state in
                state.outputGraph = outputGraph
                state.currentSource = currentSource
                state.nextSource = nextSource
                state.activePipelineSessionID = activePipelineSessionID
                state.playbackPhase = playbackPhase
                state.requestedStartTime = requestedStartTime
                state.publicTimelineOffset = publicTimelineOffset
                state.pendingTrackTransition = pendingTransitionReport.map {
                    PendingTrackTransition(report: $0, boundaryTime: pendingTransitionBoundaryTime ?? 0)
                }
                state.coordinatorTransitionPromotionNeeded = false
                state.latestPreparationReport = latestPreparationReport
                state.lastPlaybackFailure = nil
                state.suppressPlaybackFinishedEvent = suppressPlaybackFinishedEvent
                state.scheduledTrackBoundaries = []
            }
            let absoluteTimelineTime = outputGraph?.currentTime() ?? requestedStartTime
            self.refreshSnapshotOnPlaybackQueue(absoluteTimelineTime: absoluteTimelineTime)
        }
    }

    func testingHandlePlaybackFinished() async {
        await handlePlaybackFinished()
    }

    @discardableResult
    func testingRegisterScheduledTrackBoundary(sourceID: String) async -> UUID {
        await performOnPlaybackQueue {
            let boundary = ScheduledTrackBoundary(callbackID: UUID(), sourceID: sourceID)
            self.stateStore.withValue { state in
                state.scheduledTrackBoundaries.append(boundary)
            }
            return boundary.callbackID
        }
    }

    func testingScheduledTrackBoundaryCallbackID(sourceID: String) async -> UUID? {
        await performOnPlaybackQueue {
            self.stateStore.get().scheduledTrackBoundaries.first(where: { $0.sourceID == sourceID })?.callbackID
        }
    }

    func testingHandleTrackBoundaryPlayedBack(
        callbackID: UUID,
        sourceID: String,
        sessionID: String? = nil
    ) async {
        let shouldPromote = await performOnPlaybackQueue {
            let outcome = self.handleTrackBoundaryPlayedBackOnPlaybackQueue(
                callbackID: callbackID,
                sourceID: sourceID,
                sessionID: sessionID
            )
            if case .transitioned = outcome {
                return true
            }
            return false
        }

        if shouldPromote {
            await promoteCoordinatorTransitionIfNeeded()
        }
    }

    func testingHandlePlaybackFailure(_ error: Error) async {
        await handlePlaybackFailure(error)
    }
}
