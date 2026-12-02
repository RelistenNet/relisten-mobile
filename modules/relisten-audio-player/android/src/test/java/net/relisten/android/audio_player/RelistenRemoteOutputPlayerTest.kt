package net.relisten.android.audio_player

import androidx.media3.common.Player
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class RelistenRemoteOutputPlayerTest {
    private fun state(playing: Boolean, elapsedSeconds: Double? = 10.0, durationSeconds: Double? = 300.0) =
        RemoteOutputState(
            generation = 3,
            playing = playing,
            title = "Tweezer",
            artist = "Phish",
            albumTitle = "Living Room",
            albumArt = null,
            durationSeconds = durationSeconds,
            elapsedSeconds = elapsedSeconds,
            observedAtMs = 1_000_000
        )

    @Test
    fun playingPlayheadAdvancesFromTheObservationAndStopsAtTheEnd() {
        val playhead = RemoteOutputPlayhead.from(state(playing = true), nowWallMs = 1_005_000)

        assertEquals(10_000L, playhead.positionAt(1_000_000))
        assertEquals(15_000L, playhead.positionAt(1_005_000))
        assertEquals(300_000L, playhead.positionAt(2_000_000))
    }

    @Test
    fun pausedPlayheadHoldsAndOptimisticPlayResumesFromThere() {
        val paused = RemoteOutputPlayhead.from(state(playing = false), nowWallMs = 1_005_000)
        assertEquals(10_000L, paused.positionAt(1_005_000))

        val resumed = paused.withPlaying(true, nowWallMs = 1_005_000)
        assertEquals(12_000L, resumed.positionAt(1_007_000))
    }

    @Test
    fun unknownDurationIsNotCapped() {
        val playhead = RemoteOutputPlayhead.from(state(playing = true, durationSeconds = null), nowWallMs = 0)

        assertEquals(null, playhead.durationMs)
        assertEquals(1_010_000L, playhead.positionAt(2_000_000))
    }

    @Test
    fun seeksMapToTheCommandsJavaScriptHandles() {
        val current = 1

        assertEquals("nextTrack", remoteControlMethodForSeek(Player.COMMAND_SEEK_TO_NEXT, 2, current))
        assertEquals("nextTrack", remoteControlMethodForSeek(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM, 2, current))
        assertEquals("prevTrack", remoteControlMethodForSeek(Player.COMMAND_SEEK_TO_PREVIOUS, 0, current))
        // Past the restart threshold, Media3 seeks to the current item's start for "previous".
        assertEquals("prevTrack", remoteControlMethodForSeek(Player.COMMAND_SEEK_TO_PREVIOUS, current, current))
        assertEquals("seek", remoteControlMethodForSeek(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM, current, current))
        assertNull(remoteControlMethodForSeek(Player.COMMAND_SEEK_TO_MEDIA_ITEM, 2, current))
        assertNull(remoteControlMethodForSeek(Player.COMMAND_SEEK_TO_DEFAULT_POSITION, current, current))
    }
}
