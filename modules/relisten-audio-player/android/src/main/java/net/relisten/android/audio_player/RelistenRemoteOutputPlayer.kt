@file:UnstableApi

package net.relisten.android.audio_player

import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import androidx.media3.common.util.UnstableApi
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import kotlin.math.abs
import kotlin.math.roundToLong

/** What JavaScript reports a remote output (a Sonos room) is playing. Mirrors `RelistenRemoteOutputState` in index.ts. */
internal data class RemoteOutputState(
    val generation: Long,
    val playing: Boolean,
    val title: String,
    val artist: String,
    /** The room's name. */
    val albumTitle: String,
    val albumArt: String?,
    val durationSeconds: Double?,
    val elapsedSeconds: Double?,
    /** Wall-clock time, as `Date.now()`, when `elapsedSeconds` was read from the room. */
    val observedAtMs: Long
) {
    val durationMs: Long?
        get() = durationSeconds?.takeIf { it.isFinite() && it > 0 }?.let { (it * 1000).roundToLong() }

    /** Two states with the same key describe the same occurrence of a track in the same takeover. */
    val trackKey: Triple<Long, String, String>
        get() = Triple(generation, title, artist)
}

/**
 * The room's playhead, anchored at a wall-clock instant. JavaScript observes the room on its own
 * clock (`Date.now()`), so extrapolation uses wall-clock time rather than elapsedRealtime.
 *
 * A playing report goes stale at [staleAtWallMs]. JavaScript reads a playing room on a schedule
 * (`BACKGROUND_READ_MS` in sonos_room_reads.ts) and shows it paused itself once its readings go
 * stale (`STALE_READING_MS`); [STALE_AFTER_MS] is set above both, so a report that old means
 * JavaScript stopped running: its runtime died or was frozen. From then on the room counts as paused, the playhead holds, and the service lets
 * the CPU sleep. An optimistic playhead has no staleness; it lasts only until JavaScript answers
 * the command or the confirmed state returns.
 */
internal data class RemoteOutputPlayhead(
    val positionMs: Long,
    val anchorWallMs: Long,
    val playing: Boolean,
    val durationMs: Long?,
    val staleAtWallMs: Long?
) {
    fun isPlayingAt(nowWallMs: Long): Boolean {
        return playing && (staleAtWallMs == null || nowWallMs < staleAtWallMs)
    }

    fun positionAt(nowWallMs: Long): Long {
        val advancedUntil = staleAtWallMs?.coerceAtMost(nowWallMs) ?: nowWallMs
        val advanced =
            if (playing) {
                positionMs + (advancedUntil - anchorWallMs).coerceAtLeast(0)
            } else {
                positionMs
            }
        val capped = durationMs?.let { advanced.coerceAtMost(it) } ?: advanced

        return capped.coerceAtLeast(0)
    }

    /** The playhead after an optimistic play or pause, starting from where it is now. */
    fun withPlaying(playing: Boolean, nowWallMs: Long): RemoteOutputPlayhead {
        return RemoteOutputPlayhead(positionAt(nowWallMs), nowWallMs, playing, durationMs, staleAtWallMs = null)
    }

    /** The playhead after an optimistic seek, keeping the play state shown now. */
    fun seekedTo(positionMs: Long, nowWallMs: Long): RemoteOutputPlayhead {
        return RemoteOutputPlayhead(positionMs, nowWallMs, isPlayingAt(nowWallMs), durationMs, staleAtWallMs = null)
    }

    companion object {
        const val STALE_AFTER_MS = 45_000L

        fun from(state: RemoteOutputState, nowWallMs: Long): RemoteOutputPlayhead {
            val elapsedMs = state.elapsedSeconds?.takeIf { it.isFinite() }?.let { (it * 1000).roundToLong() } ?: 0L
            val observedAtMs = if (state.observedAtMs > 0) state.observedAtMs else nowWallMs

            return RemoteOutputPlayhead(
                elapsedMs,
                observedAtMs,
                state.playing,
                state.durationMs,
                staleAtWallMs = observedAtMs + STALE_AFTER_MS
            )
        }
    }
}

/**
 * Maps a session seek to the JavaScript command it stands for. Next and previous arrive as seeks to
 * the neighboring placeholder items (or, for a late previous, to the start of the current one).
 * Returns null for seeks remote mode doesn't support, such as jumping to another queue item.
 */
internal fun remoteControlMethodForSeek(seekCommand: Int, mediaItemIndex: Int, currentMediaItemIndex: Int): String? {
    return when (seekCommand) {
        Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> "nextTrack"
        Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM -> "prevTrack"
        Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM, Player.COMMAND_SEEK_TO_MEDIA_ITEM -> if (mediaItemIndex == currentMediaItemIndex) "seek" else null
        else -> null
    }
}

/**
 * The media session's player while a remote output plays the listener's queue.
 *
 * It reports the room's track and play state as its own and forwards every command to JavaScript
 * as an `onRemoteControl` event. It never produces audio. Play, pause and seek are reflected
 * optimistically so the notification responds at once; JavaScript sends the room's state after
 * every command, and if none arrives within [OPTIMISTIC_COMMAND_TIMEOUT_MS] the last confirmed
 * state returns.
 *
 * Only listeners' controllers reach this player: the JavaScript player drives the local player
 * directly, so every command here is the listener's.
 *
 * Media3's `seekToNext`/`seekToPrevious` are final and only seek when a neighboring item exists, so
 * the playlist is the current track between two placeholders. COMMAND_GET_TIMELINE is withheld,
 * so controllers (Android Auto's queue included) see only the current track.
 */
internal class RelistenRemoteOutputPlayer(
    looper: Looper,
    private val onNeedsJavaScriptChanged: () -> Unit,
    private val nowWallMs: () -> Long = System::currentTimeMillis
) : SimpleBasePlayer(looper) {
    private val handler = Handler(looper)
    private val restoreConfirmedState = Runnable {
        val confirmed = confirmed ?: return@Runnable

        Log.i(RELISTEN_AUDIO_PLAYER_LOG_TAG, "remote output command unconfirmed; restoring last state")
        playhead = RemoteOutputPlayhead.from(confirmed, nowWallMs())
        awaitingConfirmation = false
        changed()
    }
    private val reportWentStale = Runnable {
        Log.i(RELISTEN_AUDIO_PLAYER_LOG_TAG, "remote output report went stale; showing the room paused")
        changed()
    }

    private var confirmed: RemoteOutputState? = null
    private var playhead: RemoteOutputPlayhead? = null
    private var trackVersion = 0
    private var pendingDiscontinuity = false

    /** Set by an optimistic command until JavaScript sends a state or [restoreConfirmedState] runs. */
    private var awaitingConfirmation = false

    /**
     * Whether JavaScript has to keep running for the room: its latest report says the room plays
     * and isn't stale, or a command waits for its answer. An optimistic Pause counts until it is
     * confirmed, so JavaScript can still reach the room with the screen off.
     */
    val needsJavaScript: Boolean
        get() = awaitingConfirmation || playhead?.isPlayingAt(nowWallMs()) == true

    /** Applies a state JavaScript read from the room. Main thread only. */
    fun update(state: RemoteOutputState) {
        handler.removeCallbacks(restoreConfirmedState)
        handler.removeCallbacks(reportWentStale)

        val now = nowWallMs()
        val previous = confirmed
        val previousPlayhead = playhead
        val newPlayhead = RemoteOutputPlayhead.from(state, now)

        if (previous == null || previous.trackKey != state.trackKey) {
            trackVersion++
        } else if (
            previousPlayhead != null &&
            abs(newPlayhead.positionAt(now) - previousPlayhead.positionAt(now)) > POSITION_JUMP_THRESHOLD_MS
        ) {
            // Someone seeked the room, or the estimate drifted. Platform controllers only resync
            // their own extrapolated playhead on a discontinuity.
            pendingDiscontinuity = true
        }

        confirmed = state
        playhead = newPlayhead
        awaitingConfirmation = false

        val staleAtWallMs = newPlayhead.staleAtWallMs
        if (newPlayhead.isPlayingAt(now) && staleAtWallMs != null) {
            handler.postDelayed(reportWentStale, staleAtWallMs - now)
        }

        changed()
    }

    override fun getState(): State {
        val state = confirmed
        val playhead = playhead

        if (state == null || playhead == null) {
            return State.Builder().setAvailableCommands(BASE_COMMANDS).build()
        }

        val positionMs = playhead.positionAt(nowWallMs())
        val builder = State.Builder()
            .setAvailableCommands(availableCommands(state))
            .setPlaylist(playlist(state))
            .setCurrentMediaItemIndex(CURRENT_ITEM_INDEX)
            .setPlaybackState(Player.STATE_READY)
            .setPlayWhenReady(playhead.isPlayingAt(nowWallMs()), Player.PLAY_WHEN_READY_CHANGE_REASON_REMOTE)
            .setContentPositionMs { playhead.positionAt(nowWallMs()) }

        if (pendingDiscontinuity) {
            pendingDiscontinuity = false
            builder.setPositionDiscontinuity(Player.DISCONTINUITY_REASON_INTERNAL, positionMs)
        }

        return builder.build()
    }

    override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
        val method = if (playWhenReady) "play" else "pause"

        if (forwardToJavaScript(method)) {
            showOptimistically { it.withPlaying(playWhenReady, nowWallMs()) }
        }

        return Futures.immediateVoidFuture()
    }

    override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
        val method = remoteControlMethodForSeek(seekCommand, mediaItemIndex, CURRENT_ITEM_INDEX)

        if (method == null) {
            Log.i(RELISTEN_AUDIO_PLAYER_LOG_TAG, "remote output ignoring seek command=$seekCommand index=$mediaItemIndex")
            return Futures.immediateVoidFuture()
        }

        if (method != "seek") {
            forwardToJavaScript(method)
            return Futures.immediateVoidFuture()
        }

        val targetMs = positionMs.coerceAtLeast(0)
        if (forwardToJavaScript(method, positionSeconds = targetMs / 1000.0)) {
            showOptimistically { it.seekedTo(targetMs, nowWallMs()) }
        }

        return Futures.immediateVoidFuture()
    }

    override fun handleRelease(): ListenableFuture<*> {
        handler.removeCallbacks(restoreConfirmedState)
        handler.removeCallbacks(reportWentStale)
        return Futures.immediateVoidFuture()
    }

    /** Sends a listener's command to JavaScript with the generation it was meant for. */
    private fun forwardToJavaScript(method: String, positionSeconds: Double? = null): Boolean {
        val state = confirmed ?: return false

        return RelistenRemoteControlEvents.emit(
            RelistenRemoteControlEvent(method, generation = state.generation, positionSeconds = positionSeconds)
        )
    }

    private fun showOptimistically(change: (RemoteOutputPlayhead) -> RemoteOutputPlayhead) {
        val current = playhead ?: return

        playhead = change(current)
        awaitingConfirmation = true
        handler.removeCallbacks(restoreConfirmedState)
        handler.postDelayed(restoreConfirmedState, OPTIMISTIC_COMMAND_TIMEOUT_MS)
        onNeedsJavaScriptChanged()
    }

    private fun changed() {
        invalidateState()
        onNeedsJavaScriptChanged()
    }

    private fun availableCommands(state: RemoteOutputState): Player.Commands {
        return BASE_COMMANDS.buildUpon()
            .addAll(
                Player.COMMAND_PLAY_PAUSE,
                Player.COMMAND_SEEK_TO_NEXT,
                Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
                Player.COMMAND_SEEK_TO_PREVIOUS,
                Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
                Player.COMMAND_GET_CURRENT_MEDIA_ITEM,
                Player.COMMAND_GET_METADATA
            )
            .addIf(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM, state.durationMs != null)
            .build()
    }

    private fun playlist(state: RemoteOutputState): List<MediaItemData> {
        val durationMs = state.durationMs
        val current = MediaItemData.Builder("track-$trackVersion")
            .setMediaItem(
                MediaItem.Builder()
                    .setMediaId("track-$trackVersion")
                    .setMediaMetadata(metadata(state))
                    .build()
            )
            .setDurationUs(durationMs?.let { it * 1000 } ?: C.TIME_UNSET)
            .setIsSeekable(durationMs != null)
            .build()

        return listOf(placeholder("previous"), current, placeholder("next"))
    }

    private fun metadata(state: RemoteOutputState): MediaMetadata {
        // Matches the fields StreamManagement sets for local tracks, with the room on the album line.
        return MediaMetadata.Builder()
            .setTitle(state.title)
            .setArtist(state.artist)
            .setAlbumArtist(state.artist)
            .setAlbumTitle(state.albumTitle)
            .setSubtitle(state.artist)
            .setDescription(state.albumTitle)
            .setArtworkUri(state.albumArt?.takeIf { it.isNotBlank() }?.let(Uri::parse))
            .setIsBrowsable(false)
            .setIsPlayable(true)
            .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
            .build()
    }

    private fun placeholder(name: String): MediaItemData {
        return MediaItemData.Builder(name)
            .setMediaItem(MediaItem.Builder().setMediaId(name).build())
            .setIsPlaceholder(true)
            .build()
    }

    private companion object {
        const val CURRENT_ITEM_INDEX = 1
        const val OPTIMISTIC_COMMAND_TIMEOUT_MS = 5_000L
        const val POSITION_JUMP_THRESHOLD_MS = 2_000L

        /** RELEASE lets the service release this player; the session never forwards it from controllers. */
        val BASE_COMMANDS: Player.Commands = Player.Commands.Builder().add(Player.COMMAND_RELEASE).build()
    }
}
