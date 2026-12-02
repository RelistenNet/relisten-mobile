@file:UnstableApi

package net.relisten.android.audio_player

import androidx.media3.common.FlagSet
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi

// External media surfaces delegate queue movement to JS; app-originated controller calls are native.
internal class RelistenSessionPlayer(
    player: Player,
    private val controllerOrigin: RelistenControllerOrigin
) : ForwardingPlayer(player) {
    private var repeatModeState = player.repeatMode
    private var shuffleModeEnabledState = player.shuffleModeEnabled
    private val listeners = mutableSetOf<Player.Listener>()

    override fun addListener(listener: Player.Listener) {
        super.addListener(listener)
        listeners.add(listener)
    }

    override fun removeListener(listener: Player.Listener) {
        super.removeListener(listener)
        listeners.remove(listener)
    }

    override fun setRepeatMode(repeatMode: Int) {
        if (repeatModeState == repeatMode) {
            return
        }

        repeatModeState = repeatMode
        val events = Player.Events(FlagSet.Builder().add(Player.EVENT_REPEAT_MODE_CHANGED).build())
        listeners.forEach { listener ->
            listener.onRepeatModeChanged(repeatMode)
            listener.onEvents(this, events)
        }
    }

    override fun getRepeatMode(): Int {
        return repeatModeState
    }

    override fun setShuffleModeEnabled(shuffleModeEnabled: Boolean) {
        if (shuffleModeEnabledState == shuffleModeEnabled) {
            return
        }

        shuffleModeEnabledState = shuffleModeEnabled
        val events =
            Player.Events(FlagSet.Builder().add(Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED).build())
        listeners.forEach { listener ->
            listener.onShuffleModeEnabledChanged(shuffleModeEnabled)
            listener.onEvents(this, events)
        }
    }

    override fun getShuffleModeEnabled(): Boolean {
        return shuffleModeEnabledState
    }

    override fun seekToPrevious() {
        if (!controllerOrigin.isExternal() || !RelistenRemoteControlEvents.emit("prevTrack")) {
            super.seekToPrevious()
        }
    }

    override fun seekToNextMediaItem() {
        if (!controllerOrigin.isExternal() || !RelistenRemoteControlEvents.emit("nextTrack")) {
            super.seekToNextMediaItem()
        }
    }

    override fun seekToNext() {
        if (!controllerOrigin.isExternal() || !RelistenRemoteControlEvents.emit("nextTrack")) {
            super.seekToNext()
        }
    }
}
