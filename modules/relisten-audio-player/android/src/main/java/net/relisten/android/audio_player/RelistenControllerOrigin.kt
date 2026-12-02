@file:UnstableApi

package net.relisten.android.audio_player

import android.util.Log
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession

/**
 * Tells which controller sent the session command being handled.
 *
 * The app's own MediaController is the JavaScript player (RelistenGaplessAudioPlayer): its
 * commands already come from JavaScript, so they act natively. Every other controller (the
 * media notification, lock screen, Bluetooth, Android Auto) is the listener, and those commands
 * go to JavaScript, which owns the queue.
 */
internal class RelistenControllerOrigin(
    private val appPackageName: String,
    private val currentControllerProvider: () -> MediaSession.ControllerInfo?,
    private val isNotificationController: (MediaSession.ControllerInfo) -> Boolean
) {
    fun isExternal(): Boolean {
        val controller = currentControllerProvider()

        if (controller == null) {
            Log.i(RELISTEN_AUDIO_PLAYER_LOG_TAG, "remote control command with no controller; emitting")
            return true
        }

        val isNotification = isNotificationController(controller)
        val isExternal = controller.packageName != appPackageName || isNotification

        Log.i(
            RELISTEN_AUDIO_PLAYER_LOG_TAG,
            "remote control command package=${controller.packageName} notification=$isNotification emit=$isExternal"
        )

        return isExternal
    }
}
