import AVFoundation
import Foundation
@testable import GaplessMP3Player
import XCTest

final class AACPlaybackTests: XCTestCase {
    func testSplitAACRendersWithoutChangingTheTrackBoundary() async throws {
        let first = source("aac-split-a")
        let second = source("aac-split-b")
        let reference = try decode(first.url, expectedFrames: 12_347)
            + decode(second.url, expectedFrames: 9_876)
        let coordinator = GaplessPlaybackCoordinator()
        let ownerQueue = DispatchQueue(label: "AACPlaybackTests.render")
        let graph = try ownerQueue.sync {
            let engine = AVAudioEngine()
            let format = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 2)!
            try engine.enableManualRenderingMode(.offline, format: format, maximumFrameCount: 1024)
            return try PCMOutputGraph(sampleRate: 44_100, channelCount: 2, ownerQueue: ownerQueue, engine: engine)
        }
        let report = try await coordinator.prepare(current: first, next: second)
        XCTAssertEqual(report.current.trimmedDuration, 12_347.0 / 44_100, accuracy: 0.000_001)
        let boundary = expectation(description: "track boundary")
        let finished = expectation(description: "both tracks scheduled")
        try await coordinator.startPlayback(
            startTime: 0,
            playbackPolicy: .init(),
            scheduleChunk: { chunk in
                try ownerQueue.sync { try graph.schedule(chunk.chunk, playedBack: nil) }
            },
            currentTimeProvider: { 0 },
            becameReady: {},
            trackTransitionScheduled: { report, seconds in
                XCTAssertEqual(report.current.source.id, second.id)
                XCTAssertEqual(seconds * 44_100, 12_347, accuracy: 0.01)
                boundary.fulfill()
            },
            playbackFinished: { finished.fulfill() },
            playbackFailed: { error in
                XCTFail("Playback failed: \(error)")
                finished.fulfill()
            }
        )
        await fulfillment(of: [boundary, finished], timeout: 3)

        let rendered = try ownerQueue.sync {
            try graph.requestPlay()
            return try render(graph, frameCount: reference.count / 2 + 64)
        }
        XCTAssertEqual(rendered.count, reference.count + 128)
        let maximumError = zip(rendered, reference).map { abs($0 - $1) }.max() ?? .infinity
        XCTAssertLessThan(maximumError, 0.000_01)
        XCTAssertTrue(rendered.suffix(128).allSatisfy { abs($0) < 0.000_01 })
    }

    func testAACSeeksOverHTTPWithOnlyTheLargeHeaderBuffered() async throws {
        let local = source("aac-split-a")
        let localData = try Data(contentsOf: local.url)
        let freeBytes = 300 * 1024
        var remoteData = localData
        // This single-chunk fixture uses 32-bit offsets. Account for the inserted free box.
        let stco = try XCTUnwrap(remoteData.range(of: Data("stco".utf8)))
        let chunkOffset = stco.upperBound + 8
        let originalOffset = try XCTUnwrap(ByteReader(data: localData).readUInt32BE(at: chunkOffset))
        remoteData.replaceSubrange(
            chunkOffset..<(chunkOffset + 4),
            with: withUnsafeBytes(of: (originalOffset + UInt32(freeBytes)).bigEndian, Array.init)
        )
        var free = Data(withUnsafeBytes(of: UInt32(freeBytes).bigEndian, Array.init))
        free += Data("free".utf8)
        free.count = freeBytes
        let ftypLength = try XCTUnwrap(ByteReader(data: localData).readUInt32BE(at: 0))
        remoteData.insert(contentsOf: free, at: Int(ftypLength))

        let mdat = try XCTUnwrap(remoteData.range(of: Data("mdat".utf8)))
        let headerSize = mdat.upperBound
        XCTAssertGreaterThan(headerSize, 256 * 1024)
        let loader = StubHTTPDataLoader(data: remoteData, initialProgressiveChunkSize: headerSize)
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let manager = MP3SourceManager(cacheDirectory: directory, loader: loader)
        let coordinator = GaplessPlaybackCoordinator(sourceManager: manager)
        let remote = GaplessPlaybackSource(
            id: "remote",
            url: URL(string: "https://example.test/audio.m4a")!,
            cacheKey: "remote",
            expectedContentLength: Int64(remoteData.count),
            codec: .aac
        )
        let report = try await coordinator.prepare(current: remote, next: nil)
        let reference = try decode(local.url, expectedFrames: 12_347)

        for frame in [10_701, 2_567, 12_300] {
            let producer = try await TrackPCMProducer.make(
                track: .init(source: remote, metadata: report.current.metadata),
                sourceManager: manager,
                startTime: Double(frame) / 44_100,
                outputFormat: .bassLike,
                allowsParallelRangeRequests: true,
                rangeRequestSizeBytes: 1024 * 1024,
                rangePrefetchLowWatermarkBytes: 1024,
                finalizationModeProvider: { .finalTrack }
            )
            var samples: [Float] = []
            while let scheduled = try await producer.nextChunk() {
                let channels = scheduled.chunk.channels
                samples += zip(channels[0], channels[1]).flatMap { [$0.0, $0.1] }
            }
            let expected = Array(reference.dropFirst(frame * 2))
            XCTAssertEqual(samples.count, expected.count)
            // A fresh AAC decoder may synthesize different noise in perceptual-noise bands.
            // The correct frame alignment must still beat either one-frame offset.
            func meanSquareError(_ left: [Float], _ right: [Float]) -> Float {
                zip(left, right).reduce(0) { total, pair in
                    let delta = pair.0 - pair.1
                    return total + delta * delta
                } / Float(min(left.count, right.count))
            }
            let aligned = meanSquareError(samples, expected)
            XCTAssertLessThan(aligned, 0.000_001)
            XCTAssertLessThan(aligned, meanSquareError(Array(samples.dropFirst(2)), expected))
            XCTAssertLessThan(aligned, meanSquareError(samples, Array(expected.dropFirst(2))))
        }
        XCTAssertEqual(loader.recordedRangeHeaders().count, 3)
        await manager.shutdown()
        try? FileManager.default.removeItem(at: directory)
    }

    func testOfflineAACValidationRejectsATruncatedFinalPacket() throws {
        let complete = source("aac-split-a").url
        XCTAssertNoThrow(try AACFileValidation.validate(complete))
        let truncated = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: truncated) }
        try Data(contentsOf: complete).dropLast().write(to: truncated)
        XCTAssertThrowsError(try AACFileValidation.validate(truncated))
    }

    private func source(_ name: String) -> GaplessPlaybackSource {
        let url = Bundle.module.url(forResource: name, withExtension: "m4a", subdirectory: "Fixtures")!
        return GaplessPlaybackSource(id: name, url: url, cacheKey: name, codec: .aac)
    }

    private func decode(_ url: URL, expectedFrames: Int) throws -> [Float] {
        let audio = try AVAudioFile(forReading: url)
        XCTAssertEqual(audio.length, Int64(expectedFrames))
        let pcm = AVAudioPCMBuffer(pcmFormat: audio.processingFormat, frameCapacity: UInt32(expectedFrames))!
        try audio.read(into: pcm, frameCount: UInt32(expectedFrames))
        return interleave(pcm)
    }

    private func render(_ graph: PCMOutputGraph, frameCount: Int) throws -> [Float] {
        let pcm = AVAudioPCMBuffer(pcmFormat: graph.engine.manualRenderingFormat, frameCapacity: 1024)!
        var samples: [Float] = []
        while samples.count < frameCount * 2 {
            let count = min(frameCount - samples.count / 2, Int(pcm.frameCapacity))
            let status = try graph.engine.renderOffline(UInt32(count), to: pcm)
            guard status == .success, pcm.frameLength > 0 else {
                XCTFail("Render stopped at \(samples.count / 2) frames: \(status)")
                break
            }
            samples += interleave(pcm)
        }
        return samples
    }

    private func interleave(_ pcm: AVAudioPCMBuffer) -> [Float] {
        let channels = pcm.floatChannelData!
        return (0..<Int(pcm.frameLength)).flatMap { [channels[0][$0], channels[1][$0]] }
    }
}
