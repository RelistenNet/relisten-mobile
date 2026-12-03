import XCTest
@testable import GaplessMP3PlayerBackendSupport

final class RemoteOutputModeTests: XCTestCase {
    private func roomState(
        generation: Int = 7,
        playing: Bool = true,
        elapsed: TimeInterval? = 30,
        duration: TimeInterval? = 300,
        observedAtMs: Double = 1_000_000
    ) -> RemoteOutputState {
        RemoteOutputState(
            generation: generation,
            playing: playing,
            title: "Tweezer",
            artist: "Phish",
            albumTitle: "Living Room",
            albumArt: nil,
            durationSeconds: duration,
            elapsedSeconds: elapsed,
            observedAtMs: observedAtMs
        )
    }

    // MARK: Commands

    func testEveryCommandInRemoteModeGoesToJavaScriptOnceWithTheGeneration() {
        let context = RemoteOutputCommandContext(generation: 7, displayedPlaying: true, durationSeconds: 300)
        let expected: [(NativeRemoteCommand, RemoteOutputCommand)] = [
            (.play, .play),
            (.pause, .pause),
            (.togglePlayPause, .pause),
            (.changePlaybackPosition(42), .seek(positionSeconds: 42)),
            (.nextTrack, .nextTrack),
            (.previousTrack, .previousTrack),
        ]

        for (command, remoteCommand) in expected {
            XCTAssertEqual(
                NativeRemoteControlForwardingPolicy.route(command, to: context),
                RemoteOutputCommandEvent(command: remoteCommand, generation: 7),
                "\(command)"
            )
        }
    }

    func testToggleFollowsTheDisplayedExpectationNotTheConfirmedState() {
        var mode = RemoteOutputMode(confirmed: roomState(playing: true), routeBlocksKeepAlive: false)
        _ = mode.presentation.expect(.pause, nowMs: 1_001_000, nowUptime: 100)

        XCTAssertEqual(
            NativeRemoteControlForwardingPolicy.route(.togglePlayPause, to: mode.commandContext),
            RemoteOutputCommandEvent(command: .play, generation: 7)
        )
    }

    func testRemoteSeekClampsToDurationAndRejectsInvalidPositions() {
        let context = RemoteOutputCommandContext(generation: 2, displayedPlaying: false, durationSeconds: 100)

        XCTAssertEqual(
            NativeRemoteControlForwardingPolicy.route(.changePlaybackPosition(250), to: context),
            RemoteOutputCommandEvent(command: .seek(positionSeconds: 100), generation: 2)
        )
        XCTAssertNil(NativeRemoteControlForwardingPolicy.route(.changePlaybackPosition(-1), to: context))
        XCTAssertNil(NativeRemoteControlForwardingPolicy.route(.changePlaybackPosition(.nan), to: context))
    }

    // MARK: Optimistic lock screen

    func testPauseShowsAtOnceWithTheElapsedTimeFrozenWherePressed() {
        var presentation = RemoteOutputPresentation(confirmed: roomState(playing: true, elapsed: 30, observedAtMs: 1_000_000))

        let deadline = presentation.expect(.pause, nowMs: 1_010_000, nowUptime: 100)

        XCTAssertEqual(deadline, 100 + RemoteOutputPresentation.confirmationTimeout)
        XCTAssertFalse(presentation.playhead.playing)
        XCTAssertEqual(presentation.playhead.elapsed(atMs: 1_020_000, durationSeconds: 300), 40)
    }

    func testUnconfirmedCommandIsRestoredAfterTheTimeout() {
        var presentation = RemoteOutputPresentation(confirmed: roomState(playing: false))
        let deadline = presentation.expect(.play, nowMs: 1_000_000, nowUptime: 100)!

        XCTAssertFalse(presentation.restoreIfUnconfirmed(nowUptime: deadline - 0.1))
        XCTAssertTrue(presentation.playhead.playing)

        XCTAssertTrue(presentation.restoreIfUnconfirmed(nowUptime: deadline))
        XCTAssertFalse(presentation.playhead.playing)
        XCTAssertFalse(presentation.isAwaitingConfirmation)
    }

    func testAnyNewStateReplacesTheExpectationAndCancelsTheRestore() {
        var presentation = RemoteOutputPresentation(confirmed: roomState(playing: false))
        let deadline = presentation.expect(.play, nowMs: 1_000_000, nowUptime: 100)!

        // The room refused: JavaScript confirms it is still paused.
        presentation.confirm(roomState(playing: false, elapsed: 31, observedAtMs: 1_002_000))

        XCTAssertFalse(presentation.playhead.playing)
        XCTAssertEqual(presentation.playhead.elapsedSeconds, 31)
        XCTAssertFalse(presentation.restoreIfUnconfirmed(nowUptime: deadline + 1))
    }

    func testAnOlderCommandsTimerDoesNotRestoreANewerExpectation() {
        var presentation = RemoteOutputPresentation(confirmed: roomState(playing: true))
        let firstDeadline = presentation.expect(.pause, nowMs: 1_000_000, nowUptime: 100)!
        _ = presentation.expect(.play, nowMs: 1_003_000, nowUptime: 103)

        XCTAssertFalse(presentation.restoreIfUnconfirmed(nowUptime: firstDeadline))
        XCTAssertTrue(presentation.playhead.playing)
        XCTAssertTrue(presentation.isAwaitingConfirmation)
    }

    func testSkipCommandsWaitForTheRoomInsteadOfGuessing() {
        var presentation = RemoteOutputPresentation(confirmed: roomState())

        XCTAssertNil(presentation.expect(.nextTrack, nowMs: 1_000_000, nowUptime: 100))
        XCTAssertFalse(presentation.isAwaitingConfirmation)
    }

    func testPlayheadAdvancesFromItsObservationOnlyWhilePlayingAndStopsAtTheEnd() {
        let playing = RemoteOutputPlayhead(playing: true, elapsedSeconds: 290, observedAtMs: 1_000_000)
        let paused = RemoteOutputPlayhead(playing: false, elapsedSeconds: 290, observedAtMs: 1_000_000)

        XCTAssertEqual(playing.elapsed(atMs: 1_005_000, durationSeconds: 300), 295)
        XCTAssertEqual(playing.elapsed(atMs: 1_060_000, durationSeconds: 300), 300)
        XCTAssertEqual(paused.elapsed(atMs: 1_005_000, durationSeconds: 300), 290)
    }

    // MARK: Keep-alive

    private func runningKeepAlive(now: TimeInterval = 0) -> RemoteOutputKeepAlive {
        var keepAlive = RemoteOutputKeepAlive(blockedByRoute: false)
        XCTAssertEqual(keepAlive.roomStateConfirmed(playing: true, now: now), .start)
        keepAlive.startSucceeded()
        return keepAlive
    }

    func testPauseHoldsTheKeepAliveForAMinuteThenEndsItAndKeepsTheTile() {
        var keepAlive = runningKeepAlive()

        XCTAssertEqual(keepAlive.roomStateConfirmed(playing: false, now: 10), .none)
        XCTAssertEqual(keepAlive.releaseDeadlinePassed(now: 69), .none)
        XCTAssertEqual(keepAlive.releaseDeadlinePassed(now: 70), .stop)

        XCTAssertFalse(keepAlive.isRunning)
        XCTAssertTrue(keepAlive.showsNowPlaying)
    }

    func testPausedRoomKeepsTheSessionButStopsRenderingSilence() {
        var keepAlive = runningKeepAlive()
        XCTAssertTrue(keepAlive.rendersSilence)

        _ = keepAlive.roomStateConfirmed(playing: false, now: 10)

        XCTAssertTrue(keepAlive.isRunning)
        XCTAssertFalse(keepAlive.rendersSilence)
        XCTAssertEqual(keepAlive.roomStateConfirmed(playing: true, now: 20), .none)
        XCTAssertTrue(keepAlive.rendersSilence)
    }

    func testPauseCommandStopsSilenceBeforeTheRoomConfirmsAndAnUnconfirmedPauseRestoresIt() {
        var keepAlive = runningKeepAlive()

        keepAlive.pauseCommandReceived()
        XCTAssertFalse(keepAlive.rendersSilence)

        keepAlive.commandUnconfirmed()
        XCTAssertTrue(keepAlive.rendersSilence)
    }

    func testPlayCommandRendersSilenceBeforeTheRoomConfirms() {
        var keepAlive = runningKeepAlive()
        _ = keepAlive.roomStateConfirmed(playing: false, now: 10)

        XCTAssertEqual(keepAlive.playCommandReceived(now: 20), .none)
        XCTAssertTrue(keepAlive.rendersSilence)
    }

    func testResumingWithinTheHoldCancelsTheRelease() {
        var keepAlive = runningKeepAlive()
        _ = keepAlive.roomStateConfirmed(playing: false, now: 10)

        XCTAssertEqual(keepAlive.roomStateConfirmed(playing: true, now: 20), .none)
        XCTAssertEqual(keepAlive.releaseDeadlinePassed(now: 70), .none)
        XCTAssertTrue(keepAlive.isRunning)
    }

    func testPlayCommandAfterTheHoldEndedStartsTheKeepAliveAgain() {
        var keepAlive = runningKeepAlive()
        _ = keepAlive.roomStateConfirmed(playing: false, now: 10)
        _ = keepAlive.releaseDeadlinePassed(now: 70)

        XCTAssertEqual(keepAlive.playCommandReceived(now: 100), .start)
    }

    func testAirPlayOrCarPlayRouteSuppressesTheKeepAliveAndTheTile() {
        var blocked = RemoteOutputKeepAlive(blockedByRoute: true)
        XCTAssertEqual(blocked.roomStateConfirmed(playing: true, now: 0), .none)
        XCTAssertEqual(blocked.playCommandReceived(now: 100), .none)
        XCTAssertFalse(blocked.showsNowPlaying)

        var running = runningKeepAlive()
        XCTAssertEqual(running.routeChanged(blocksKeepAlive: true), .stop)
        XCTAssertFalse(running.showsNowPlaying)
        XCTAssertEqual(running.routeChanged(blocksKeepAlive: false), .start)
    }

    func testRefusedActivationHidesTheTileUntilAStartSucceeds() {
        var keepAlive = RemoteOutputKeepAlive(blockedByRoute: false)
        XCTAssertEqual(keepAlive.roomStateConfirmed(playing: true, now: 0), .start)
        keepAlive.startFailed()
        XCTAssertFalse(keepAlive.showsNowPlaying)

        XCTAssertEqual(keepAlive.roomStateConfirmed(playing: true, now: 15), .start)
        keepAlive.startSucceeded()
        XCTAssertTrue(keepAlive.showsNowPlaying)
    }

    func testInterruptionEndsTheKeepAliveAndShouldResumeRestartsIt() {
        var keepAlive = runningKeepAlive()

        XCTAssertEqual(keepAlive.interruptionBegan(), .stop)
        XCTAssertEqual(keepAlive.roomStateConfirmed(playing: true, now: 5), .none)
        XCTAssertEqual(keepAlive.interruptionEnded(shouldResume: true), .start)
    }

    func testInterruptionEndingWithoutShouldResumeDoesNotRestartAndYieldsTheTile() {
        var keepAlive = runningKeepAlive()
        _ = keepAlive.interruptionBegan()

        XCTAssertEqual(keepAlive.interruptionEnded(shouldResume: false), .none)
        XCTAssertFalse(keepAlive.showsNowPlaying)
        // The room still plays; its unchanged state doesn't take the session back.
        XCTAssertEqual(keepAlive.roomStateConfirmed(playing: true, now: 20), .none)
        // A Play from the listener does.
        XCTAssertEqual(keepAlive.playCommandReceived(now: 100), .start)
    }

    func testRoomRestartedFromAnotherControllerDoesNotTakeTheSessionBack() {
        var keepAlive = runningKeepAlive()
        _ = keepAlive.interruptionBegan()
        _ = keepAlive.interruptionEnded(shouldResume: false)

        _ = keepAlive.roomStateConfirmed(playing: false, now: 20)
        XCTAssertEqual(keepAlive.roomStateConfirmed(playing: true, now: 30), .none)
        XCTAssertFalse(keepAlive.showsNowPlaying)
    }

    func testRepeatedInterruptionBeganKeepsWhatWasRunningAtTheFirst() {
        var keepAlive = runningKeepAlive()

        XCTAssertEqual(keepAlive.interruptionBegan(), .stop)
        XCTAssertEqual(keepAlive.interruptionBegan(), .none)
        XCTAssertEqual(keepAlive.interruptionEnded(shouldResume: true), .start)
    }

    func testRoomPausedDuringTheInterruptionStaysOffAndKeepsTheTile() {
        var keepAlive = runningKeepAlive()
        _ = keepAlive.interruptionBegan()
        _ = keepAlive.roomStateConfirmed(playing: false, now: 10)

        XCTAssertEqual(keepAlive.interruptionEnded(shouldResume: false), .none)
        XCTAssertTrue(keepAlive.showsNowPlaying)
        XCTAssertEqual(keepAlive.releaseDeadlinePassed(now: 1_000), .none)
    }

    func testInterruptionWhileTheKeepAliveWasOffNeverStartsIt() {
        var keepAlive = runningKeepAlive()
        _ = keepAlive.roomStateConfirmed(playing: false, now: 10)
        _ = keepAlive.releaseDeadlinePassed(now: 70)

        XCTAssertEqual(keepAlive.interruptionBegan(), .none)
        XCTAssertEqual(keepAlive.interruptionEnded(shouldResume: true), .none)
        XCTAssertTrue(keepAlive.showsNowPlaying)
    }

    func testShouldResumeRetriesAStartRefusedBeforeTheInterruption() {
        var keepAlive = RemoteOutputKeepAlive(blockedByRoute: false)
        _ = keepAlive.roomStateConfirmed(playing: true, now: 0)
        keepAlive.startFailed()

        XCTAssertEqual(keepAlive.interruptionBegan(), .none)
        XCTAssertEqual(keepAlive.interruptionEnded(shouldResume: true), .start)
    }

    func testAPlayTheRoomNeverConfirmsIsReleasedAfterTheHold() {
        var keepAlive = runningKeepAlive()
        _ = keepAlive.roomStateConfirmed(playing: false, now: 10)
        _ = keepAlive.releaseDeadlinePassed(now: 70)

        XCTAssertEqual(keepAlive.playCommandReceived(now: 100), .start)
        keepAlive.startSucceeded()

        XCTAssertEqual(keepAlive.releaseDeadlinePassed(now: 100 + RemoteOutputKeepAlive.pauseHold), .stop)
    }

    func testAConfirmedPlayCancelsTheHoldFromThePlayCommand() {
        var keepAlive = runningKeepAlive()
        _ = keepAlive.roomStateConfirmed(playing: false, now: 10)
        _ = keepAlive.releaseDeadlinePassed(now: 70)
        _ = keepAlive.playCommandReceived(now: 100)
        keepAlive.startSucceeded()

        XCTAssertEqual(keepAlive.roomStateConfirmed(playing: true, now: 102), .none)
        XCTAssertEqual(keepAlive.releaseDeadlinePassed(now: 200), .none)
        XCTAssertTrue(keepAlive.isRunning)
    }

    func testANewRoomTakingOverReclaimsTheTileAfterYielding() {
        var mode = RemoteOutputMode(confirmed: roomState(generation: 1), routeBlocksKeepAlive: false)
        XCTAssertEqual(mode.confirm(roomState(generation: 1), nowUptime: 0), .start)
        mode.keepAlive.startSucceeded()
        _ = mode.keepAlive.interruptionBegan()
        _ = mode.keepAlive.interruptionEnded(shouldResume: false)

        XCTAssertEqual(mode.confirm(roomState(generation: 2), nowUptime: 30), .start)
        XCTAssertTrue(mode.keepAlive.showsNowPlaying)
    }
}
