@file:UnstableApi

package net.relisten.android.audio_player

import android.content.Context
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import io.github.expo.modules.v2.JavaScriptThrowable
import io.github.expo.modules.v2.async.Promise
import net.relisten.android.audio_player.gapless.internal.clipConfiguration

/** Main thread only. A preview never joins the service's queue or media session. */
internal class ClipPreview {
    private class PreviewError(override val code: String, message: String, cause: Throwable? = null) :
        JavaScriptThrowable(message, cause)

    private var active: Session? = null

    private inner class Session(
        val audio: ExoPlayer,
        val startMs: Long,
        val completion: Promise<Boolean>
    ) : Player.Listener {
        override fun onPlaybackStateChanged(playbackState: Int) {
            if (active === this && playbackState == Player.STATE_ENDED) stop(finished = true)
        }

        override fun onPlayerError(error: PlaybackException) {
            if (active === this) stop(error = error)
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            // Headphone disconnects and lost focus must not leave a resumable preview.
            if (active === this && !playWhenReady && reason != Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) {
                stop()
            }
        }

        override fun onPlaybackSuppressionReasonChanged(playbackSuppressionReason: Int) {
            if (active === this && playbackSuppressionReason != Player.PLAYBACK_SUPPRESSION_REASON_NONE) stop()
        }
    }

    val positionMs: Long?
        get() {
            val session = active ?: return null
            if (session.audio.playbackState != Player.STATE_READY) return null
            return session.startMs + session.audio.currentPosition
        }

    fun start(context: Context, url: String, startMs: Long, endMs: Long, promise: Promise<Boolean>) {
        stop()
        if (startMs < 0 || endMs <= startMs) {
            promise.reject(PreviewError("invalid_range", "Invalid preview range"))
            return
        }

        try {
            // Keep the queue's long read-ahead out of the editor, especially on repeated nudges.
            val loadControl = DefaultLoadControl.Builder()
                .setBufferDurationsMs(2_000, 5_000, 250, 500)
                .build()
            val audio = relistenPlayerBuilder(context).setLoadControl(loadControl).build()
            val session = Session(audio, startMs, promise)
            active = session
            audio.addListener(session)
            val item = MediaItem.Builder()
                .setUri(url)
                .setClippingConfiguration(clipConfiguration(startMs, endMs))
                .build()
            audio.setMediaItem(item)
            audio.prepare()
            audio.play()
        } catch (error: RuntimeException) {
            if (active != null) stop(error = error)
            else promise.reject(PreviewError("clip_preview_failed", "Could not play this clip", error))
        }
    }

    fun setPaused(paused: Boolean) {
        active?.audio?.playWhenReady = !paused
    }

    fun stop(finished: Boolean = false, error: Throwable? = null) {
        val session = active ?: return
        active = null
        session.audio.removeListener(session)
        session.audio.release()
        if (error == null) session.completion.resolve(finished)
        else session.completion.reject(PreviewError("clip_preview_failed", "Could not play this clip", error))
    }
}
