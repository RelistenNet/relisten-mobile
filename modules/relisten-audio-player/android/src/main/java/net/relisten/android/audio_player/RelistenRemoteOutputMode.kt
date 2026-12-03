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
 * fronts the room instead of the phone's player.
 *
 * Entering swaps the session's player for a [RelistenRemoteOutputPlayer], so the notification,
 * lock screen, Bluetooth and Android Auto show the room and send their commands to JavaScript.
 * Exiting swaps the local player back. Media3 keeps the service in the foreground while the
 * session's player reports playing, so the remote player's play state drives that too. The
 * JavaScript player drives the local player directly, so the swap never changes what it sees.
 *
 * While JavaScript has work to do for the room ([RelistenRemoteOutputPlayer.needsJavaScript]),
 * this holds a partial wake lock. ExoPlayer released its own when local playback stopped, and
 * without one the CPU sleeps with the screen off, so JavaScript stops reading the room and can't
 * reach it to carry out a lock-screen command.
 */
internal class RelistenRemoteOutputMode(
    context: Context,
    private val session: MediaSession,
    private val localSessionPlayer: Player,
    private val onNeedsJavaScriptChanged: () -> Unit
) {
    private val wakeLock: PowerManager.WakeLock =
        context.getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Relisten:RemoteOutput")
            .apply { setReferenceCounted(false) }

    private var remotePlayer: RelistenRemoteOutputPlayer? = null

    val needsJavaScript: Boolean
        get() = remotePlayer?.needsJavaScript == true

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

        // Fill the player before the swap so the session never fronts an empty, idle player,
        // which would drop the notification and the foreground service.
        val player = RelistenRemoteOutputPlayer(localSessionPlayer.applicationLooper, ::needsJavaScriptChanged)
        player.update(state)
        session.player = player
        remotePlayer = player

        needsJavaScriptChanged()
    }

    private fun exit() {
        val player = remotePlayer ?: return

        Log.i(RELISTEN_AUDIO_PLAYER_LOG_TAG, "remote output mode exited")
        remotePlayer = null
        session.player = localSessionPlayer
        player.release()

        needsJavaScriptChanged()
    }

    private fun needsJavaScriptChanged() {
        if (needsJavaScript && !wakeLock.isHeld) {
            // No timeout: the room can play for hours. The remote player stops needing JavaScript
            // once its report goes stale, so a silent JavaScript can't hold the lock for long.
            wakeLock.acquire()
        } else if (!needsJavaScript && wakeLock.isHeld) {
            wakeLock.release()
        }

        onNeedsJavaScriptChanged()
    }
}
