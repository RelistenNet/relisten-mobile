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
import net.relisten.android.audio_player.RelistenPlaybackService
import net.relisten.android.audio_player.gapless.RelistenGaplessAudioPlayer
import net.relisten.android.audio_player.gapless.RelistenPlaybackState
import net.relisten.android.audio_player.gapless.relistenPlaybackStateFromPlayer


/**
 * Connects the JavaScript player to the playback service's local player.
 *
 * The MediaController only binds the service, which creates it and keeps it alive while JavaScript
 * runs. Commands go straight to the service's [RelistenPlaybackService.localPlayer] in this
 * process, not through the media session: in remote mode the session fronts a Sonos room instead,
 * and the JavaScript player must keep seeing only the phone's own playback.
 *
 * If the service goes away while JavaScript still runs, its session disconnects the controller and
 * its player is released. This drops that player, reports Stopped, and binds again, which creates
 * a new service with a new local player.
 */
class ExoPlayerLifecycle internal constructor(private val player: RelistenGaplessAudioPlayer) :
    Player.Listener {
    // The connection callback needs the main looper too. Keep commands in order
    // without blocking it, including a pause or stop issued during the first play.
    private val pending = ArrayDeque<(Player) -> Unit>()

    internal fun whenConnected(command: (Player) -> Unit) {
        val local = player.exoPlayer
        if (local != null) {
            command(local)
        } else {
            pending.addLast(command)
            if (controller == null) setupExoPlayer()
        }
    }

    /** The controller holding the service binding; null once JavaScript tears the player down. */
    private var controller: ListenableFuture<MediaController>? = null

    internal fun setupExoPlayer() {
        val appContext = player.reactContext.applicationContext
        val sessionToken =
            SessionToken(appContext, ComponentName(appContext, RelistenPlaybackService::class.java))
        val controllerFuture = MediaController.Builder(appContext, sessionToken)
            .setApplicationLooper(appContext.mainLooper)
            .setListener(object : MediaController.Listener {
                override fun onDisconnected(controller: MediaController) {
                    serviceDisconnected()
                }
            })
            .buildAsync()
        controller = controllerFuture
        controllerFuture.addListener(
            {
                if (controller !== controllerFuture) return@addListener
                try {
                    controllerFuture.get()
                } catch (error: Exception) {
                    Log.e("relisten-audio-player", "Could not connect playback service", error)
                    controller = null
                    pending.clear()
                    return@addListener
                }

                // Connecting ran the service's onCreate, on this same main thread.
                val localPlayer = checkNotNull(RelistenPlaybackService.localPlayer) {
                    "playback service connected without a local player"
                }
                localPlayer.addListener(this@ExoPlayerLifecycle)

                player.exoPlayer = localPlayer
                while (pending.isNotEmpty()) pending.removeFirst()(localPlayer)
            },
            appContext.mainExecutor
        )
    }

    internal fun maybeTearDownExoPlayer() {
        player.activeStream = null
        player.nextStream = null

        // The local player belongs to the service and outlives this JavaScript player.
        player.exoPlayer?.let {
            it.removeListener(this)
            it.stop()
        }
        player.exoPlayer = null

        val controllerFuture = controller
        controller = null
        pending.clear()
        controllerFuture?.let(MediaController::releaseFuture)
    }

    private fun serviceDisconnected() {
        // Teardown releases the controller on purpose; only an unexpected disconnect reconnects.
        if (controller == null) {
            return
        }

        Log.w("relisten-audio-player", "playback service disconnected; reconnecting")
        player.exoPlayer?.removeListener(this)
        player.exoPlayer = null
        player.activeStream = null
        player.nextStream = null
        player.currentState = RelistenPlaybackState.Stopped

        setupExoPlayer()
    }

    private fun updatePlaybackState() {
        val exoPlayer = player.exoPlayer ?: return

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
            forStreamable = player.activeStream?.streamable ?: return
        )
    }

    override fun onMediaItemTransition(
        mediaItem: MediaItem?,
        reason: @Player.MediaItemTransitionReason Int
    ) {
        Log.i("relisten-audio-player", "exoplayer.onMediaItemTransition: $mediaItem $reason")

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
