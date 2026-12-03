@file:UnstableApi

package net.relisten.android.audio_player

import androidx.media3.common.FlagSet
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi

/**
 * The phone's own playback: ExoPlayer as the JavaScript player drives it.
 *
 * JavaScript owns the queue, so repeat and shuffle are labels for media controllers to read. They
 * never reach ExoPlayer, which only ever holds the current track and the preloaded next one.
 */
internal class RelistenLocalPlayer(player: Player) : ForwardingPlayer(player) {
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
}
