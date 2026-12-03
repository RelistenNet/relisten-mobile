@file:UnstableApi

package net.relisten.android.audio_player

import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi

/**
 * The media session's player during local playback.
 *
 * Only listeners' controllers reach it (the notification, lock screen, Bluetooth, Android Auto):
 * the JavaScript player drives the [RelistenLocalPlayer] underneath directly. Next and previous
 * go to JavaScript, which owns the queue; they act natively only when no JavaScript is listening.
 */
internal class RelistenSessionPlayer(localPlayer: Player) : ForwardingPlayer(localPlayer) {
    override fun seekToPrevious() {
        if (!RelistenRemoteControlEvents.emit("prevTrack")) {
            super.seekToPrevious()
        }
    }

    override fun seekToNextMediaItem() {
        if (!RelistenRemoteControlEvents.emit("nextTrack")) {
            super.seekToNextMediaItem()
        }
    }

    override fun seekToNext() {
        if (!RelistenRemoteControlEvents.emit("nextTrack")) {
            super.seekToNext()
        }
    }
}
