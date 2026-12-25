package net.relisten.android.audio_player.gapless

import androidx.media3.common.Player

enum class RelistenPlaybackState {
    Stopped, Playing, Paused, Stalled,
}

internal fun relistenPlaybackStateFromPlayer(player: Player) = when {
    player.playbackState == Player.STATE_ENDED || player.mediaItemCount == 0 -> RelistenPlaybackState.Stopped
    !player.playWhenReady -> RelistenPlaybackState.Paused
    player.playbackState == Player.STATE_BUFFERING -> RelistenPlaybackState.Stalled
    player.playbackState == Player.STATE_READY -> RelistenPlaybackState.Playing
    else -> RelistenPlaybackState.Paused
}
