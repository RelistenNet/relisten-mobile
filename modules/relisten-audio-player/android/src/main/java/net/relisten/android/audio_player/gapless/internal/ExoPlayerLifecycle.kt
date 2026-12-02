package net.relisten.android.audio_player.gapless.internal

import android.annotation.SuppressLint
import android.content.ComponentName
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import net.relisten.android.audio_player.RelistenPlaybackService
import net.relisten.android.audio_player.isRelistenRemoteOutputMediaItem
import net.relisten.android.audio_player.gapless.RelistenGaplessAudioPlayer
import net.relisten.android.audio_player.gapless.RelistenPlaybackState
import net.relisten.android.audio_player.gapless.relistenPlaybackStateFromPlayer


class ExoPlayerLifecycle internal constructor(private val player: RelistenGaplessAudioPlayer) :
    Player.Listener {
    /**
     * This controller is connected to the media session, which fronts a remote output (a Sonos
     * room) in remote mode. The room is not local playback, so while the session reports it this
     * player stays Stopped and reports no track changes.
     */
    private var frontingRemoteOutput = false

    internal fun maybeSetupExoPlayer(): Player {
        val exoPlayer = player.exoPlayer
        if (exoPlayer != null) {
            return exoPlayer
        }

        return player.exoPlayerFuture.get()
    }

    var controllerFuture: ListenableFuture<MediaController>? = null

    internal fun setupExoPlayer() {
        val appContext = player.reactContext.applicationContext
        val sessionToken =
            SessionToken(appContext, ComponentName(appContext, RelistenPlaybackService::class.java))
        val controllerFuture = MediaController.Builder(appContext, sessionToken)
            .setApplicationLooper(appContext.mainLooper).buildAsync()
        controllerFuture.addListener(
            {
                val mediaController = controllerFuture.get()
                mediaController.addListener(this@ExoPlayerLifecycle)

                player.exoPlayer = mediaController
                player.exoPlayerFuture.complete(mediaController)
            },
            MoreExecutors.directExecutor()
        )

        this.controllerFuture = controllerFuture
    }

    internal fun maybeTearDownExoPlayer() {
        player.activeStream = null
        player.nextStream = null

        player.exoPlayer?.let {
            it.stop()
            it.release()
        }

        player.exoPlayer = null
    }

    private fun updatePlaybackState() {
        val exoPlayer = player.exoPlayer ?: return

        if (isRelistenRemoteOutputMediaItem(exoPlayer.currentMediaItem)) {
            player.currentState = RelistenPlaybackState.Stopped
            return
        }

        player.currentState = relistenPlaybackStateFromPlayer(exoPlayer)
    }

    override fun onPlaybackStateChanged(playbackState: @Player.State Int) {
        Log.i("relisten-audio-player", "exoplayer.onPlaybackStateChanged: $playbackState")

        updatePlaybackState()
    }

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
        Log.i(
            "relisten-audio-player",
            "exoplayer.onPlayWhenReadyChanged: playWhenReady=$playWhenReady reason=$reason"
        )

        updatePlaybackState()
    }

    override fun onPlayerError(error: PlaybackException) {
        Log.e("relisten-audio-player", "exoplayer.onPlayerError: $error")

        val message = arrayOf(
            error.message ?: "No error message",
            error.cause?.message,
            error.cause?.cause?.message
        ).filterNotNull().joinToString(": ")

        player.delegate?.errorStartingStream(
            player,
            relistenPlaybackErrorFromPlaybackException(
                PlaybackException(message, error.cause, error.errorCode)
            ),
            forStreamable = player.activeStream!!.streamable
        )
    }

    override fun onMediaItemTransition(
        mediaItem: MediaItem?,
        reason: @Player.MediaItemTransitionReason Int
    ) {
        Log.i("relisten-audio-player", "exoplayer.onMediaItemTransition: $mediaItem $reason")

        if (isRelistenRemoteOutputMediaItem(mediaItem)) {
            frontingRemoteOutput = true
            return
        }

        if (frontingRemoteOutput) {
            frontingRemoteOutput = false

            // Leaving remote mode returns the session to the empty local player. That is not a
            // local track ending, and JavaScript may already be starting the phone's stream.
            if (mediaItem == null) {
                return
            }
        }

        val previousStream = player.activeStream
        val nextStream = player.nextStream

        if (mediaItem == null) {
            player.delegate?.trackChanged(
                player,
                previousStreamable = null,
                currentStreamable = null
            )
            // Removing the last item need not change the cached transport state.
            player.emitPlaybackSnapshot(checkpoint = true)
        } else if (previousStream?.mediaItem == mediaItem) {
            player.delegate?.trackChanged(
                player,
                previousStreamable = null,
                currentStreamable = previousStream.streamable
            )
            player.emitPlaybackSnapshot(checkpoint = true)
        } else if (nextStream?.mediaItem == mediaItem) {
            player.activeStream = nextStream
            player.nextStream = null

            player.exoPlayer?.let {
                it.removeMediaItems(0, it.currentMediaItemIndex)
            }

            player.delegate?.trackChanged(
                player,
                previousStreamable = previousStream?.streamable,
                currentStreamable = nextStream.streamable
            )
            player.emitPlaybackSnapshot(checkpoint = true)
        } else {
            Log.e(
                "relisten-audio-player",
                "nextStream.mediaItem ${nextStream?.mediaItem} and previousStream.mediaItem ${previousStream?.mediaItem} doesn't match onMediaItemTransition mediaItem ${mediaItem}"
            )
        }
    }
}
