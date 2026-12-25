import Foundation

private let coordinatorLifecycleLog = RelistenPlaybackLogger(layer: .coordinator, category: .lifecycle)
private let coordinatorPreloadLog = RelistenPlaybackLogger(layer: .coordinator, category: .preload)

struct ScheduledProducerChunk: Sendable {
    var sourceID: String
    var chunk: PCMChunk
    var isTerminalChunk: Bool
}

/// Coordinates metadata loading, source opening, decode pacing, and track handoff.
///
/// The coordinator intentionally sits above low-level IO/decode primitives and below
/// any queueing or bridge concerns. Its job is to make one current track and one next
/// track look like a single continuous PCM timeline.
actor GaplessPlaybackCoordinator {
    typealias PlaybackClock = @Sendable () async throws -> TimeInterval

    struct RuntimeStatus: Sendable {
        var isReadyToPlay: Bool
        var scheduledThroughTime: TimeInterval
        var currentSourceDownload: SourceDownloadStatus?
        var nextSourceDownload: SourceDownloadStatus?
        var playbackFailure: GaplessPlaybackFailure?
    }

    fileprivate struct PreparedTrack: Sendable {
        var source: GaplessPlaybackSource
        var metadata: MP3TrackMetadata
        var clipTransport: ClipTransport?
    }

    private struct PreparedPlayback: Sendable {
        var current: PreparedTrack
        var next: PreparedTrack?
        var report: GaplessPreparationReport
    }

    private struct ActivePlaybackContext {
        var currentSourceID: String
        var currentTrackDuration: TimeInterval
        var currentStartTime: TimeInterval
        var currentTrackTimelineOrigin: TimeInterval
        var plan: PlaybackSessionPlan
        var currentTimeProvider: PlaybackClock
    }

    private struct NextProducerTaskState {
        var currentSourceID: String
        var nextSourceID: String
        var task: Task<TrackPCMProducer, Error>
    }

    private struct PendingTrackTransition: Sendable {
        var preparedPlayback: PreparedPlayback
        var boundaryTime: TimeInterval
    }

    private let sourceManager: MP3SourceManager
    private let outputFormat: PlaybackSessionOutputFormat
    private let parser = MP3GaplessMetadataParser()
    private var preparedPlayback: PreparedPlayback?
    private var pendingTransitionPlayback: PendingTrackTransition?
    private var activePipeline: PlaybackOperation?
    private var playbackTask: Task<Void, Never>?
    private var isReadyToPlay = false
    private var scheduledThroughTime: TimeInterval = 0
    private var playbackStartTime: TimeInterval = 0
    private var lastPlaybackFailure: GaplessPlaybackFailure?
    private var activePlaybackContext: ActivePlaybackContext?
    private var nextProducerTaskState: NextProducerTaskState?
    private var readyForFade: TrackPCMProducer?

    init(
        sourceManager: MP3SourceManager = MP3SourceManager(),
        outputFormat: PlaybackSessionOutputFormat = .bassLike
    ) {
        self.sourceManager = sourceManager
        self.outputFormat = outputFormat
    }

    func setRuntimeEventHandler(_ handler: (@Sendable (GaplessRuntimeEvent) -> Void)?) async {
        await sourceManager.setRuntimeEventHandler(handler)
    }

    func setHTTPLogHandler(_ handler: (@Sendable (GaplessHTTPLogEvent) -> Void)?) async {
        await sourceManager.setHTTPLogHandler(handler)
    }

    /// Parses metadata for the current and optional next track and validates that each
    /// track can be normalized into the fixed session output format.
    func prepare(
        current: GaplessPlaybackSource,
        next: GaplessPlaybackSource?,
        operation: PlaybackOperation,
        eventHandler: (@Sendable (GaplessPreparationEvent) -> Void)? = nil
    ) async throws -> GaplessPreparationReport {
        let prepareStartedAt = Date()
        coordinatorLifecycleLog.debug(
            "started",
            "prepare",
            playbackLogField("src", current.id),
            playbackLogField("next", next?.id)
        )
        try operation.checkCancellation()
        self.stopPlayback()

        do {
            eventHandler?(.phase("Loading current track metadata"))
            let currentTrack = try await loadTrackMetadata(current, eventHandler: eventHandler)
            let nextTrack: PreparedTrack?

            if let next {
                eventHandler?(.phase("Loading next track metadata"))
                nextTrack = try await loadTrackMetadata(next, eventHandler: eventHandler)
            } else {
                nextTrack = nil
            }

            try validateNormalizable(currentTrack)
            if let nextTrack {
                try validateNormalizable(nextTrack)
            }

            try operation.checkCancellation()
            let report = makeReport(current: currentTrack, next: nextTrack)
            preparedPlayback = PreparedPlayback(current: currentTrack, next: nextTrack, report: report)
            isReadyToPlay = false
            scheduledThroughTime = 0
            playbackStartTime = 0
            lastPlaybackFailure = nil
            eventHandler?(.prepared(report))
            coordinatorLifecycleLog.info(
                "succeeded",
                "prepare",
                playbackLogField("src", current.id),
                playbackLogDurationField("dur", Date().timeIntervalSince(prepareStartedAt))
            )
            return report
        } catch {
            coordinatorLifecycleLog.error(
                "failed",
                "prepare",
                playbackLogField("src", current.id),
                playbackLogErrorField(String(describing: error))
            )
            throw error
        }
    }

    func setNext(_ source: GaplessPlaybackSource?, operation: PlaybackOperation) async throws -> GaplessPreparationReport {
        try operation.checkCancellation()
        let nextTrack: PreparedTrack?
        if let source {
            do {
                nextTrack = try await loadTrackMetadata(source, eventHandler: nil)
            } catch {
                try operation.checkCancellation()
                throw error
            }
        } else {
            nextTrack = nil
        }

        try operation.checkCancellation()
        guard var preparedPlayback else {
            throw GaplessMP3PlayerError.sourceNotPrepared
        }

        if let nextTrack {
            try validateNormalizable(nextTrack)
        }

        preparedPlayback.next = nextTrack
        preparedPlayback.report = makeReport(current: preparedPlayback.current, next: nextTrack)
        self.preparedPlayback = preparedPlayback
        refreshNextProducerTaskIfNeeded()
        return preparedPlayback.report
    }

    /// Starts the streaming playback loop. Callers provide the scheduling/time hooks so
    /// this actor remains platform-neutral and testable without owning AVFoundation.
    func startPlayback(
        pipeline: PlaybackOperation,
        startTime: TimeInterval,
        playbackPolicy: GaplessPlaybackPolicy,
        scheduleChunk: @escaping @Sendable (ScheduledProducerChunk) async throws -> Void,
        currentTimeProvider: @escaping PlaybackClock,
        trackTransitionScheduled: @escaping @Sendable (GaplessPreparationReport, TimeInterval) async -> Void,
        playbackFinished: @escaping @Sendable () async -> Void,
        playbackFailed: @escaping @Sendable (Error) async -> Void
    ) throws {
        guard let preparedPlayback else {
            throw GaplessMP3PlayerError.sourceNotPrepared
        }

        try pipeline.checkCancellation()
        stopPlayback()
        activePipeline = pipeline
        scheduledThroughTime = startTime
        playbackStartTime = startTime
        lastPlaybackFailure = nil

        playbackTask = Task {
            do {
                try await self.runPlayback(
                    preparedPlayback: preparedPlayback,
                    startTime: startTime,
                    plan: PlaybackSessionPlan(policy: playbackPolicy),
                    scheduleChunk: scheduleChunk,
                    currentTimeProvider: currentTimeProvider,
                    trackTransitionScheduled: trackTransitionScheduled,
                    playbackFinished: playbackFinished
                )
            } catch is CancellationError {
                return
            } catch {
                guard !Task.isCancelled, !pipeline.isCancelled else { return }
                self.recordPlaybackFailure(error)
                await playbackFailed(error)
                return
            }
        }
    }

    func stopCancelledPlayback() {
        // A newer Play may already have started while the seek was suspended.
        guard activePipeline?.isCancelled == true else { return }
        stopPlayback()
    }

    private func stopPlayback() {
        activePipeline = nil
        playbackTask?.cancel()
        playbackTask = nil
        pendingTransitionPlayback = nil
        activePlaybackContext = nil
        cancelNextProducerTask()
        isReadyToPlay = false
        scheduledThroughTime = 0
        playbackStartTime = 0
    }

    /// Full teardown keeps ordinary stop/pause/seek semantics intact by reserving
    /// source-session shutdown for backend/engine destruction only.
    func teardown() async {
        let cancelledPlaybackTask = playbackTask
        let cancelledNextProducerTask = nextProducerTaskState?.task
        stopPlayback()
        await sourceManager.shutdown()
        await waitForCancelledPlaybackTask(cancelledPlaybackTask)
        await waitForCancelledNextProducerTask(cancelledNextProducerTask)
    }

    /// Returns high-level runtime state for the CLI and app bridge. The status focuses
    /// on actionable playback information rather than exposing every internal actor field.
    func status(
        current: GaplessPlaybackSource?,
        next: GaplessPlaybackSource?,
        currentTime: TimeInterval
    ) async -> RuntimeStatus {
        async let currentStatus = sourceManager.downloadStatus(for: current)
        async let nextStatus = sourceManager.downloadStatus(for: next)

        return await RuntimeStatus(
            isReadyToPlay: isReadyToPlay,
            scheduledThroughTime: max(scheduledThroughTime - currentTime, 0),
            currentSourceDownload: currentStatus,
            nextSourceDownload: nextStatus,
            playbackFailure: lastPlaybackFailure
        )
    }

    private func recordPlaybackFailure(_ error: Error) {
        lastPlaybackFailure = GaplessPlaybackFailure.make(from: error)
        isReadyToPlay = false
        scheduledThroughTime = 0
    }

    /// Metadata is loaded through the source manager so HTTP/local/cache all share the
    /// same prefix-reading behavior.
    private func loadTrackMetadata(
        _ source: GaplessPlaybackSource,
        eventHandler: (@Sendable (GaplessPreparationEvent) -> Void)?
    ) async throws -> PreparedTrack {
        let (metadataData, fingerprint, transport) = try await sourceManager.metadataData(for: source, eventHandler: eventHandler)
        let metadata = try parser.parse(source: source, data: metadataData, fingerprint: fingerprint)
        return PreparedTrack(source: source, metadata: metadata, clipTransport: transport)
    }

    /// Builds producers for the current and next tracks, then drains them in sequence
    /// onto the same output timeline. The startup-buffer threshold intentionally trades
    /// a small amount of latency for fewer initial underruns.
    private func runPlayback(
        preparedPlayback: PreparedPlayback,
        startTime: TimeInterval,
        plan: PlaybackSessionPlan,
        scheduleChunk: @escaping @Sendable (ScheduledProducerChunk) async throws -> Void,
        currentTimeProvider: @escaping PlaybackClock,
        trackTransitionScheduled: @escaping @Sendable (GaplessPreparationReport, TimeInterval) async -> Void,
        playbackFinished: @escaping @Sendable () async -> Void
    ) async throws {
        let startupBufferTarget = max(plan.currentStartupBufferDuration, 0.15)
        let maxBufferedAhead = max(startupBufferTarget * 3, 3)
        var currentPlayback = preparedPlayback
        var currentStartTime = startTime
        var currentTrackTimelineOrigin = 0.0
        var currentProducer = try await TrackPCMProducer.make(
            track: currentPlayback.current,
            sourceManager: sourceManager,
            startTime: currentStartTime,
            outputFormat: outputFormat,
            allowsParallelRangeRequests: plan.allowsParallelSeekRangeRequests,
            rangeRequestSizeBytes: plan.seekRangeRequestSizeBytes,
            rangePrefetchLowWatermarkBytes: plan.seekRangePrefetchLowWatermarkBytes,
            finalizationModeProvider: makeFinalizationModeProvider(for: currentPlayback.current.source.id)
        )

        while true {
            try Task.checkCancellation()
            installActivePlaybackContext(
                playback: currentPlayback,
                currentStartTime: currentStartTime,
                currentTrackTimelineOrigin: currentTrackTimelineOrigin,
                plan: plan,
                currentTimeProvider: currentTimeProvider
            )

            let mixedNext = try await drainProducer(
                currentProducer,
                startupBufferTarget: startupBufferTarget,
                maxBufferedAhead: maxBufferedAhead,
                scheduleChunk: scheduleChunk,
                currentTimeProvider: currentTimeProvider
            )

            let nextProducer: TrackPCMProducer
            // Scheduling the boundary suspends the actor. A queue edit during
            // that callback must not pair old audio with the new track's ID.
            if let mixedNext, readyForFade === mixedNext {
                nextProducer = mixedNext
                cancelNextProducerTask()
            } else if let prepared = try await resolveNextProducer(for: currentPlayback.current.source.id) {
                nextProducer = prepared
            } else {
                break
            }

            // Mixed frames belong to the incoming track. Its clock starts at the
            // first frame of overlap, just like a seek to zero on that occurrence.
            let transitionBoundaryTime = mixedNext != nil ? scheduledThroughTime
                : currentTrackTimelineOrigin + currentPlayback.report.current.trimmedDuration
            let playbackForTransition = playbackSnapshot(for: currentPlayback.current.source.id) ?? currentPlayback
            if let pendingTransition = schedulePendingTransition(
                from: playbackForTransition,
                boundaryTime: transitionBoundaryTime
            ) {
                await trackTransitionScheduled(
                    pendingTransition.preparedPlayback.report,
                    pendingTransition.boundaryTime
                )
                currentPlayback = pendingTransition.preparedPlayback
            } else {
                break
            }

            currentProducer = nextProducer
            currentStartTime = 0
            currentTrackTimelineOrigin = transitionBoundaryTime
        }

        try Task.checkCancellation()
        activePlaybackContext = nil
        cancelNextProducerTask()

        isReadyToPlay = true
        await playbackFinished()
    }

    func promotePendingTransition() {
        guard let pendingTransitionPlayback else { return }
        preparedPlayback = pendingTransitionPlayback.preparedPlayback
        self.pendingTransitionPlayback = nil
        refreshNextProducerTaskIfNeeded()
    }

    private func installActivePlaybackContext(
        playback: PreparedPlayback,
        currentStartTime: TimeInterval,
        currentTrackTimelineOrigin: TimeInterval,
        plan: PlaybackSessionPlan,
        currentTimeProvider: @escaping PlaybackClock
    ) {
        activePlaybackContext = ActivePlaybackContext(
            currentSourceID: playback.current.source.id,
            currentTrackDuration: playback.report.current.trimmedDuration,
            currentStartTime: currentStartTime,
            currentTrackTimelineOrigin: currentTrackTimelineOrigin,
            plan: plan,
            currentTimeProvider: currentTimeProvider
        )
        refreshNextProducerTaskIfNeeded()
    }

    private func refreshNextProducerTaskIfNeeded() {
        guard let activePlaybackContext,
              let playback = playbackSnapshot(for: activePlaybackContext.currentSourceID),
              let nextTrack = playback.next else {
            cancelNextProducerTask()
            return
        }

        guard activePlaybackContext.plan.allowsParallelCurrentAndNextDownloads else {
            cancelNextProducerTask()
            return
        }

        if let nextProducerTaskState,
           nextProducerTaskState.currentSourceID == activePlaybackContext.currentSourceID,
           nextProducerTaskState.nextSourceID != nextTrack.source.id {
            coordinatorPreloadLog.info(
                "superseded",
                "preload",
                playbackLogField("src", nextProducerTaskState.nextSourceID),
                playbackLogField("next", nextTrack.source.id)
            )
        }

        if let nextProducerTaskState,
           nextProducerTaskState.currentSourceID == activePlaybackContext.currentSourceID,
           nextProducerTaskState.nextSourceID == nextTrack.source.id {
            return
        }

        cancelNextProducerTask()
        nextProducerTaskState = NextProducerTaskState(
            currentSourceID: activePlaybackContext.currentSourceID,
            nextSourceID: nextTrack.source.id,
            task: makeNextProducerTask(
                nextTrack: nextTrack,
                currentTrackDuration: activePlaybackContext.currentTrackDuration,
                currentStartTime: activePlaybackContext.currentStartTime,
                currentTrackTimelineOrigin: activePlaybackContext.currentTrackTimelineOrigin,
                plan: activePlaybackContext.plan,
                currentTimeProvider: activePlaybackContext.currentTimeProvider
            )
        )
        coordinatorPreloadLog.info(
            "scheduled",
            "next producer",
            playbackLogField("src", nextTrack.source.id)
        )
    }

    private func cancelNextProducerTask() {
        readyForFade = nil
        nextProducerTaskState?.task.cancel()
        nextProducerTaskState = nil
    }

    private func waitForCancelledPlaybackTask(_ task: Task<Void, Never>?) async {
        await task?.value
    }

    private func waitForCancelledNextProducerTask(_ task: Task<TrackPCMProducer, Error>?) async {
        do {
            _ = try await task?.value
        } catch is CancellationError {
        } catch {
        }
    }

    private func overlap(from duration: TimeInterval, into next: PreparedTrack) -> TimeInterval {
        // Leave at least half of each clip for its other transition.
        max(0, min(next.source.crossfade ?? 0, 12, duration / 2, trimmedDuration(for: next) / 2))
    }

    private func makeNextProducerTask(
        nextTrack: PreparedTrack,
        currentTrackDuration: TimeInterval,
        currentStartTime: TimeInterval,
        currentTrackTimelineOrigin: TimeInterval,
        plan: PlaybackSessionPlan,
        currentTimeProvider: @escaping PlaybackClock
    ) -> Task<TrackPCMProducer, Error> {
        let fade = overlap(from: currentTrackDuration, into: nextTrack)
        let transitionTime = currentTrackDuration - fade
        return Task {
            var position = currentStartTime
            while !plan.shouldBeginNextTrackPreload(currentTime: position, transitionTime: transitionTime) {
                try Task.checkCancellation()
                try await Task.sleep(for: .milliseconds(50))
                position = try await currentTimeProvider() - currentTrackTimelineOrigin
            }
            try Task.checkCancellation()
            try await sourceManager.preload(nextTrack.source)
            var warmup = plan
            warmup.nextTrackWarmupDuration = max(plan.nextTrackWarmupDuration, fade)
            let producer = try await makeImmediateNextProducer(nextTrack: nextTrack, plan: warmup)
            try Task.checkCancellation()
            if fade > 0 { readyForFade = producer }
            return producer
        }
    }

    private func resolveNextProducer(for currentSourceID: String) async throws -> TrackPCMProducer? {
        while true {
            try Task.checkCancellation()
            refreshNextProducerTaskIfNeeded()

            guard let nextProducerTaskState,
                  nextProducerTaskState.currentSourceID == currentSourceID else {
                guard let activePlaybackContext,
                      activePlaybackContext.currentSourceID == currentSourceID,
                      let playback = playbackSnapshot(for: currentSourceID),
                      let nextTrack = playback.next else {
                    return nil
                }
                return try await makeImmediateNextProducer(nextTrack: nextTrack, plan: activePlaybackContext.plan)
            }

            do {
                let producer = try await nextProducerTaskState.task.value
                if let playback = playbackSnapshot(for: currentSourceID),
                   let nextTrack = playback.next,
                   nextTrack.source.id == nextProducerTaskState.nextSourceID {
                    if self.nextProducerTaskState?.currentSourceID == nextProducerTaskState.currentSourceID,
                       self.nextProducerTaskState?.nextSourceID == nextProducerTaskState.nextSourceID {
                        self.nextProducerTaskState = nil
                    }
                    return producer
                }
                coordinatorPreloadLog.warn(
                    "abandoned",
                    "preload",
                    playbackLogField("src", nextProducerTaskState.nextSourceID),
                    playbackLogField("current", playbackSnapshot(for: currentSourceID)?.current.source.id)
                )
            } catch is CancellationError {
                // Only retry when a queue edit replaced this preload.
                if Task.isCancelled || self.nextProducerTaskState?.task == nextProducerTaskState.task {
                    throw CancellationError()
                }
            }
        }
    }

    private func makeImmediateNextProducer(
        nextTrack: PreparedTrack,
        plan: PlaybackSessionPlan
    ) async throws -> TrackPCMProducer {
        let producer = try await TrackPCMProducer.make(
            track: nextTrack,
            sourceManager: sourceManager,
            startTime: 0,
            outputFormat: outputFormat,
            allowsParallelRangeRequests: plan.allowsParallelSeekRangeRequests,
            rangeRequestSizeBytes: plan.seekRangeRequestSizeBytes,
            rangePrefetchLowWatermarkBytes: plan.seekRangePrefetchLowWatermarkBytes,
            finalizationModeProvider: makeFinalizationModeProvider(for: nextTrack.source.id)
        )
        try await producer.prefetch(minimumDuration: plan.nextTrackWarmupDuration)
        return producer
    }

    private func drainProducer(
        _ producer: TrackPCMProducer,
        startupBufferTarget: TimeInterval,
        maxBufferedAhead: TimeInterval,
        scheduleChunk: @escaping @Sendable (ScheduledProducerChunk) async throws -> Void,
        currentTimeProvider: @escaping PlaybackClock
    ) async throws -> TrackPCMProducer? {
        while var scheduledChunk = try await producer.nextChunk() {
            try Task.checkCancellation()

            // Backpressure is based on scheduled-ahead time instead of raw bytes because
            // audible underruns are what matter at this layer.
            // The playhead cannot precede the start. Fill the initial buffer
            // even if the listener paused before the first chunk arrived.
            while scheduledThroughTime - playbackStartTime > maxBufferedAhead {
                let now = try await currentTimeProvider()
                try Task.checkCancellation()
                if scheduledThroughTime - now <= maxBufferedAhead { break }
                try await Task.sleep(for: .milliseconds(50))
            }

            let end = scheduledThroughTime + producer.duration(for: scheduledChunk.chunk)
            // Do not wait for a slow successor. A late preload shortens or skips
            // the overlap and the original gapless handoff remains available.
            var mixedNext: TrackPCMProducer?
            if !scheduledChunk.isTerminalChunk, let incoming = readyForFade,
               let active = activePlaybackContext,
               let next = playbackSnapshot(for: active.currentSourceID)?.next {
                let remaining = active.currentTrackTimelineOrigin + active.currentTrackDuration - end
                let fade = overlap(from: active.currentTrackDuration, into: next)
                if remaining <= fade && remaining > 0 {
                    try await producer.prefetch(minimumDuration: fade + 0.05)
                    try Task.checkCancellation()
                    if readyForFade === incoming && producer.mixTail(into: incoming, maximum: fade) {
                        mixedNext = incoming
                        scheduledChunk.isTerminalChunk = true
                    }
                }
            }
            try await scheduleChunk(scheduledChunk)
            try Task.checkCancellation()
            scheduledThroughTime = end

            if !isReadyToPlay && (scheduledThroughTime - playbackStartTime) >= startupBufferTarget {
                isReadyToPlay = true
            }
            if let mixedNext { return mixedNext }
        }
        return nil
    }

    /// The track's playable length: its clip when the source has one, else the whole file
    /// without encoder delay and padding.
    private func trimmedDuration(for track: PreparedTrack) -> TimeInterval {
        track.source.clipDuration(fileDuration: fileTrimmedDuration(for: track.metadata))
    }

    private func fileTrimmedDuration(for metadata: MP3TrackMetadata) -> TimeInterval {
        guard let durationUs = metadata.durationUs else { return 0 }
        let totalFrames = max(Int64(durationUs) * Int64(metadata.sampleRate) / 1_000_000, 0)
        let trimmedFrames = max(
            totalFrames - Int64(metadata.encoderDelayFrames) - Int64(metadata.encoderPaddingFrames),
            0
        )
        return Double(trimmedFrames) / Double(metadata.sampleRate)
    }

    private func playbackSnapshot(for currentSourceID: String) -> PreparedPlayback? {
        if let preparedPlayback, preparedPlayback.current.source.id == currentSourceID {
            return preparedPlayback
        }
        if let pendingTransitionPlayback,
           pendingTransitionPlayback.preparedPlayback.current.source.id == currentSourceID {
            return pendingTransitionPlayback.preparedPlayback
        }
        return nil
    }

    private func makeFinalizationModeProvider(
        for sourceID: String
    ) -> @Sendable () async -> TrackPCMProducer.FinalizationMode {
        { [weak self] in
            guard let self else { return .finalTrack }
            return await self.finalizationMode(for: sourceID)
        }
    }

    private func finalizationMode(for sourceID: String) -> TrackPCMProducer.FinalizationMode {
        guard let playback = playbackSnapshot(for: sourceID) else {
            return .finalTrack
        }
        return playback.next == nil ? .finalTrack : .transition
    }

    private func schedulePendingTransition(from preparedPlayback: PreparedPlayback, boundaryTime: TimeInterval) -> PendingTrackTransition? {
        guard let nextTrack = preparedPlayback.next else { return nil }
        let transitionedPlayback = PreparedPlayback(
            current: nextTrack,
            next: nil,
            report: makeReport(current: nextTrack, next: nil)
        )
        let pendingTransition = PendingTrackTransition(
            preparedPlayback: transitionedPlayback,
            boundaryTime: boundaryTime
        )
        pendingTransitionPlayback = pendingTransition
        coordinatorPreloadLog.info(
            "committed",
            "next producer",
            playbackLogField("src", nextTrack.source.id)
        )
        return pendingTransition
    }

    private func makeReport(current: PreparedTrack, next: PreparedTrack?) -> GaplessPreparationReport {
        return GaplessPreparationReport(
            current: .init(
                source: current.source,
                metadata: current.metadata,
                trimmedDuration: trimmedDuration(for: current)
            ),
            next: next.map {
                .init(
                    source: $0.source,
                    metadata: $0.metadata,
                    trimmedDuration: trimmedDuration(for: $0)
                )
            },
            sampleRate: outputFormat.sampleRate,
            outputChannelCount: outputFormat.channelCount,
            transitionIsContinuous: next != nil
        )
    }

    private func validateNormalizable(_ track: PreparedTrack) throws {
        guard outputFormat.canNormalize(
            sampleRate: track.metadata.sampleRate,
            channelCount: track.metadata.channelCount
        ) else {
            throw GaplessMP3PlayerError.unsupportedFormat(
                "Track format cannot be normalized into \(outputFormat.sampleRate) Hz / \(outputFormat.channelCount) ch"
            )
        }
    }
}

/// Produces trimmed PCM for one track from a source session + decoder.
///
/// This stays nested in the coordinator file because its invariants are tightly coupled
/// to the coordinator's "one track at a time, one transition boundary" model.
private final class TrackPCMProducer: @unchecked Sendable {
    enum FinalizationMode {
        case transition
        case finalTrack
    }

    private let track: GaplessPlaybackCoordinator.PreparedTrack
    private let readSession: SourceReadSession
    private let decoder: MP3FrameDecoder
    private let trimEngine: GaplessTrimEngine
    private let normalizer: PCMFormatNormalizer
    private let finalizationModeProvider: @Sendable () async -> FinalizationMode

    private var prefetchedChunks: [ScheduledProducerChunk] = []
    private var lookaheadChunk: PCMChunk?
    /// Source-rate frames left before the clip's end; nil plays to the end of the file.
    private var remainingClipFrames: Int64?
    private var hasFedData = false
    private var reachedEndOfStream = false
    private var hasFinalized = false

    private init(
        track: GaplessPlaybackCoordinator.PreparedTrack,
        sourceManager: MP3SourceManager,
        startTime: TimeInterval,
        outputFormat: PlaybackSessionOutputFormat,
        allowsParallelRangeRequests: Bool,
        rangeRequestSizeBytes: Int64,
        rangePrefetchLowWatermarkBytes: Int64,
        finalizationModeProvider: @escaping @Sendable () async -> FinalizationMode
    ) async throws {
        self.track = track
        // `startTime` is relative to the clip, so a clipped source starts further in.
        let fileStartTime = track.source.clipStartTime + max(startTime, 0)
        let seekPlan = TrackSeekPlanner.plan(metadata: track.metadata, startTime: fileStartTime)
        // Seeking uses metadata-derived byte offsets when possible, but the decoder still
        // starts from whole MP3 frames. Any residual sample inaccuracy is corrected by
        // `GaplessTrimEngine`.
        self.readSession = try await sourceManager.makeReadSession(
            for: track.source,
            startingOffset: seekPlan.byteOffset,
            contentLength: track.metadata.fingerprint.contentLength,
            clipTransport: track.clipTransport,
            // This estimate limits prefetch only. Decoded frames determine the cut.
            clipEndOffset: track.source.clipEnd.map {
                TrackSeekPlanner.plan(metadata: track.metadata, startTime: $0).byteOffset
            },
            allowsParallelRangeRequests: allowsParallelRangeRequests,
            readIntent: fileStartTime > 0 ? .seekStart : .normalStart,
            rangeRequestSizeBytes: rangeRequestSizeBytes,
            rangePrefetchLowWatermarkBytes: rangePrefetchLowWatermarkBytes
        )
        self.decoder = try MP3FrameDecoder(metadata: track.metadata)
        self.trimEngine = GaplessTrimEngine(
            channelCount: track.metadata.channelCount,
            sampleRate: Double(track.metadata.sampleRate),
            startFrames: seekPlan.trimStartFrames,
            endFrames: track.metadata.encoderPaddingFrames
        )
        self.normalizer = try PCMFormatNormalizer(
            inputSampleRate: Double(track.metadata.sampleRate),
            inputChannelCount: track.metadata.channelCount,
            outputFormat: outputFormat
        )
        self.finalizationModeProvider = finalizationModeProvider
        if let clipEnd = track.source.clipEnd {
            let remaining = max(clipEnd - fileStartTime, 0)
            self.remainingClipFrames = Int64(remaining * Double(track.metadata.sampleRate))
        }
    }

    /// Pulls decoded PCM until either a trimmed chunk is ready or the track is finalized.
    func nextChunk() async throws -> ScheduledProducerChunk? {
        if !prefetchedChunks.isEmpty {
            return prefetchedChunks.removeFirst()
        }

        return try await decodeChunk()
    }

    private func decodeChunk() async throws -> ScheduledProducerChunk? {
        guard let currentChunk = try await dequeueNextRawChunk() else {
            return nil
        }

        let nextChunk = try await dequeueNextRawChunk()
        if let nextChunk {
            lookaheadChunk = nextChunk
        }

        return ScheduledProducerChunk(
            sourceID: track.source.id,
            chunk: currentChunk,
            isTerminalChunk: nextChunk == nil
        )
    }

    private func dequeueNextRawChunk() async throws -> PCMChunk? {
        if let lookaheadChunk {
            self.lookaheadChunk = nil
            return lookaheadChunk
        }

        if hasFinalized {
            return nil
        }

        while true {
            if remainingClipFrames == 0 {
                // The clip ended; the rest of the file is not part of the track, so stop
                // without decoding or downloading it.
                hasFinalized = true
                return try await finalize()
            }
            switch try decoder.readChunk() {
            case .chunk(let chunk):
                if var output = trimEngine.process(chunk) {
                    if let remaining = remainingClipFrames {
                        if Int64(output.frameCount) > remaining {
                            output = output.prefix(Int(remaining))
                        }
                        remainingClipFrames = remaining - Int64(output.frameCount)
                    }
                    if let normalized = try normalizer.normalize(output), !normalized.isEmpty {
                        return normalized
                    }
                }
            case .needMoreData:
                if reachedEndOfStream {
                    hasFinalized = true
                    return try await finalize()
                }

                switch try await readSession.read(maxLength: SourceReadSizing.decoderReadSize) {
                case .available(let data):
                    try decoder.feed(data, isDiscontinuous: !hasFedData)
                    hasFedData = true
                case .awaitMoreData:
                    continue
                case .endOfStream:
                    reachedEndOfStream = true
                    decoder.markEndOfStream()
                }
            case .endOfStream:
                hasFinalized = true
                return try await finalize()
            }
        }
    }

    func duration(for chunk: PCMChunk) -> TimeInterval {
        Double(chunk.frameCount) / chunk.sampleRate
    }

    func prefetch(minimumDuration: TimeInterval) async throws {
        guard minimumDuration > 0 else { return }

        var bufferedDuration = prefetchedChunks.reduce(0) { $0 + duration(for: $1.chunk) }
        while bufferedDuration < minimumDuration {
            // Always decode new frames. nextChunk() would recycle the first
            // prefetched buffer and count it repeatedly toward the target.
            try Task.checkCancellation()
            guard let chunk = try await decodeChunk() else { return }
            prefetchedChunks.append(chunk)
            bufferedDuration += duration(for: chunk.chunk)
        }
    }

    /// Mix only a complete decoded tail. If a duration estimate was short,
    /// keep scheduling it normally until the real boundary comes into view.
    func mixTail(into incoming: TrackPCMProducer, maximum: TimeInterval) -> Bool {
        guard prefetchedChunks.last?.isTerminalChunk == true,
              let first = prefetchedChunks.first else { return false }
        let count = prefetchedChunks.reduce(0) { $0 + $1.chunk.frameCount }
        guard count > 1, count <= Int(maximum * first.chunk.sampleRate),
              incoming.prefetchedChunks.reduce(0, { $0 + $1.chunk.frameCount }) >= count else { return false }

        let tail = first.chunk.channels.indices.map { channel in
            prefetchedChunks.flatMap { $0.chunk.channels[channel] }
        }
        var offset = 0
        for i in incoming.prefetchedChunks.indices {
            let frames = min(count - offset, incoming.prefetchedChunks[i].chunk.frameCount)
            for frame in 0..<frames {
                let angle = Float(offset + frame) / Float(count - 1) * (.pi / 2)
                let outGain = cos(angle)
                let inGain = sin(angle)
                for channel in tail.indices {
                    let sample = tail[channel][offset + frame] * outGain
                        + incoming.prefetchedChunks[i].chunk.channels[channel][frame] * inGain
                    incoming.prefetchedChunks[i].chunk.channels[channel][frame] = max(-1, min(1, sample))
                }
            }
            offset += frames
            if offset == count { break }
        }
        prefetchedChunks.removeAll()
        return true
    }

    static func make(
        track: GaplessPlaybackCoordinator.PreparedTrack,
        sourceManager: MP3SourceManager,
        startTime: TimeInterval,
        outputFormat: PlaybackSessionOutputFormat,
        allowsParallelRangeRequests: Bool,
        rangeRequestSizeBytes: Int64,
        rangePrefetchLowWatermarkBytes: Int64,
        finalizationModeProvider: @escaping @Sendable () async -> FinalizationMode
    ) async throws -> TrackPCMProducer {
        try await TrackPCMProducer(
            track: track,
            sourceManager: sourceManager,
            startTime: startTime,
            outputFormat: outputFormat,
            allowsParallelRangeRequests: allowsParallelRangeRequests,
            rangeRequestSizeBytes: rangeRequestSizeBytes,
            rangePrefetchLowWatermarkBytes: rangePrefetchLowWatermarkBytes,
            finalizationModeProvider: finalizationModeProvider
        )
    }

    /// Transition boundaries drop the retained tail; final tracks drop encoder padding.
    private func finalize() async throws -> PCMChunk? {
        let trailingChunk: PCMChunk?
        switch await finalizationModeProvider() {
        case .transition:
            trimEngine.finishForTransition()
            trailingChunk = nil
        case .finalTrack:
            trailingChunk = trimEngine.finishFinalTrack(dropFinalPadding: true)
        }

        let normalizedTrailingChunk: PCMChunk?
        if let trailingChunk {
            normalizedTrailingChunk = try normalizer.normalize(trailingChunk)
        } else {
            normalizedTrailingChunk = nil
        }

        let flushedChunk = try normalizer.flush()
        switch (normalizedTrailingChunk, flushedChunk) {
        case let (.some(lhs), .some(rhs)):
            return lhs.appended(with: rhs)
        case let (.some(lhs), nil):
            return lhs
        case let (nil, .some(rhs)):
            return rhs
        case (nil, nil):
            return nil
        }
    }
}
