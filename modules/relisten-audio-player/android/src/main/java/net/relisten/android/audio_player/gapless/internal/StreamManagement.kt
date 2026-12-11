package net.relisten.android.audio_player.gapless.internal

import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import net.relisten.android.audio_player.gapless.RelistenGaplessAudioPlayer
import net.relisten.android.audio_player.gapless.RelistenGaplessAudioStream
import net.relisten.android.audio_player.gapless.RelistenGaplessStreamable

class StreamManagement internal constructor(private val player: RelistenGaplessAudioPlayer) {
    fun buildStream(streamable: RelistenGaplessStreamable): RelistenGaplessAudioStream {
        return RelistenGaplessAudioStream(
                streamable = streamable,
                mediaItem = MediaItem
                        .Builder()
                        .setMediaId(streamable.identifier)
                        .setUri(streamable.url.toString())
                        // A trimmed playlist entry. Media3 reports the clip's own
                        // position and duration, and moves on at its end.
                        .setClippingConfiguration(
                                MediaItem.ClippingConfiguration
                                        .Builder()
                                        .setStartPositionMs(streamable.startMs ?: 0)
                                        .setEndPositionMs(streamable.endMs ?: C.TIME_END_OF_SOURCE)
                                        .build()
                        )
                        .setMediaMetadata(
                                MediaMetadata
                                        .Builder()
                                        .setArtist(streamable.artist)
                                        .setAlbumArtist(streamable.artist)
                                        .setAlbumTitle(streamable.albumTitle)
                                        .setArtworkUri(streamable.albumArtUri())
                                        .setSubtitle(streamable.artist)
                                        .setDescription(streamable.albumTitle)
                                        .setTitle(streamable.title)
                                        .build()
                        )
                        .build(),
        )
    }
}
