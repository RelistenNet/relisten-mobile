@file:UnstableApi

package net.relisten.android.audio_player

import android.content.Context
import android.os.PowerManager
import android.util.Log
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession

/**
 * Carries JavaScript's remote output state from the module to the playback service.
 *
 * The module writes and the service applies. The latest state is kept so a service created (or
 * recreated) while remote mode lasts picks it up in onCreate. Main thread only.
 */
internal object RelistenRemoteOutput {
    private var state: RemoteOutputState? = null
    private var observer: ((RemoteOutputState?) -> Unit)? = null

    fun update(state: RemoteOutputState?) {
        this.state = state
        observer?.invoke(state)
    }

    fun attach(observer: (RemoteOutputState?) -> Unit) {
        this.observer = observer
        state?.let(observer)
    }

    fun detach() {
        observer = null
    }
}

/**
 * Remote mode: while a remote output (a Sonos room) plays the listener's queue, the media session
 * fronts the room instead of ExoPlayer.
 *
 * Entering swaps the session's player for a [RelistenRemoteOutputPlayer], so the notification,
 * lock screen, Bluetooth and Android Auto show the room and send their commands to JavaScript.
 * Exiting swaps the local player back. Media3 keeps the service in the foreground while the
 * session's player reports playing, so the remote player's play state drives that too.
 *
 * While the room plays, this holds a partial wake lock. ExoPlayer released its own when local
 * playback stopped, and without one the CPU sleeps with the screen off, so JavaScript stops
 * reading the room. The lock follows the reported play state, optimistic commands included, so a
 * Play pressed on the lock screen keeps the CPU awake until JavaScript has reached the room.
 */
internal class RelistenRemoteOutputMode(
    context: Context,
    private val session: MediaSession,
    private val localSessionPlayer: Player,
    private val localExoPlayer: Player,
    private val controllerOrigin: RelistenControllerOrigin,
    private val onPlayingChanged: () -> Unit
) {
    private val wakeLock: PowerManager.WakeLock =
        context.getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Relisten:RemoteOutput")
            .apply { setReferenceCounted(false) }

    private val playingListener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            playingChanged()
        }
    }

    private var remotePlayer: RelistenRemoteOutputPlayer? = null

    val isPlaying: Boolean
        get() = remotePlayer?.isPlaying == true

    fun apply(state: RemoteOutputState?) {
        if (state == null) {
            exit()
            return
        }

        val player = remotePlayer
        if (player == null) {
            enter(state)
        } else {
            player.update(state)
        }
    }

    /** Ends remote mode and drops the wake lock. Called from service teardown. */
    fun release() {
        exit()

        if (wakeLock.isHeld) {
            wakeLock.release()
        }
    }

    private fun enter(state: RemoteOutputState) {
        Log.i(RELISTEN_AUDIO_PLAYER_LOG_TAG, "remote output mode entered")

        // JavaScript stops the local stream before a room takes over. Its stop reaches ExoPlayer
        // through the app's controller and may land after the swap, where the remote player
        // drops it, so clear the local queue here: remote mode never coexists with local audio.
        localExoPlayer.stop()
        localExoPlayer.clearMediaItems()

        // Fill the player before the swap so the session never fronts an empty, idle player,
        // which would drop the notification and the foreground service.
        val player = RelistenRemoteOutputPlayer(localSessionPlayer.applicationLooper, controllerOrigin)
        player.update(state)
        player.addListener(playingListener)
        session.player = player
        remotePlayer = player

        playingChanged()
    }

    private fun exit() {
        val player = remotePlayer ?: return

        Log.i(RELISTEN_AUDIO_PLAYER_LOG_TAG, "remote output mode exited")
        remotePlayer = null
        session.player = localSessionPlayer
        player.removeListener(playingListener)
        player.release()

        playingChanged()
    }

    private fun playingChanged() {
        if (isPlaying && !wakeLock.isHeld) {
            // No timeout: the room can play for hours. Pause, exit and service teardown release it.
            wakeLock.acquire()
        } else if (!isPlaying && wakeLock.isHeld) {
            wakeLock.release()
        }

        onPlayingChanged()
    }
}
