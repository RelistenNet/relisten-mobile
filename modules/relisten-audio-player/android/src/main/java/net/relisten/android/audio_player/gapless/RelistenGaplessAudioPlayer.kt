package net.relisten.android.audio_player.gapless

import com.facebook.react.bridge.ReactApplicationContext
import android.os.Handler
import android.os.Looper
import androidx.media3.common.Player
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import kotlinx.coroutines.cancel
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import net.relisten.android.audio_player.gapless.internal.ExoPlayerLifecycle
import net.relisten.android.audio_player.gapless.internal.PlaybackUpdates
import net.relisten.android.audio_player.gapless.internal.StreamManagement
import java.util.UUID
import java.util.concurrent.FutureTask

class RelistenGaplessAudioPlayer(internal val reactContext: ReactApplicationContext) {
    var delegate: RelistenGaplessAudioPlayerDelegate? = null

    internal var exoPlayer: Player? = null

    internal var activeStream: RelistenGaplessAudioStream? = null
    internal var nextStream: RelistenGaplessAudioStream? = null

    internal val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    internal val exoplayerLifecycle = ExoPlayerLifecycle(this)
    internal val streamManagement = StreamManagement(this)
    internal val playbackUpdates = PlaybackUpdates(this)

    private val snapshotSessionId = UUID.randomUUID().toString()

    init {
        scope.launch { exoplayerLifecycle.setupExoPlayer() }
    }

    private var snapshotSequence = 0L

    fun requestPlaybackSnapshot() {
        runOnControllerThread {
            emitPlaybackSnapshot(checkpoint = true)
        }
    }

    /** Capture identity, seconds and transport state together on the controller looper. */
    internal fun emitPlaybackSnapshot(checkpoint: Boolean = false) {
        val controller = exoPlayer ?: return
        val identifier = controller.currentMediaItem?.mediaId
        val stream = listOfNotNull(activeStream, nextStream)
            .firstOrNull { it.streamable.identifier == identifier }
        val elapsed = stream?.let { (controller.currentPosition / 1000.0).coerceAtLeast(0.0) }
        val duration = stream?.let {
            (controller.duration / 1000.0).takeIf { it.isFinite() && it > 0 }
        }
        val playbackState = if (identifier == null) {
            RelistenPlaybackState.Stopped
        } else {
            relistenPlaybackStateFromPlayer(controller)
        }
        val snapshot = mapOf<String, Any?>(
            "sessionId" to snapshotSessionId,
            "sequence" to ++snapshotSequence,
            "identifier" to stream?.streamable?.identifier,
            "sourceTrackUuid" to stream?.streamable?.cacheKey,
            "elapsed" to elapsed,
            "duration" to duration,
            "playbackState" to playbackState.toString(),
            "checkpoint" to checkpoint
        )
        delegate?.playbackSnapshot(this, snapshot)
    }

    private val controllerHandler by lazy { Handler(reactContext.mainLooper) }

    private fun isOnControllerThread(): Boolean = Looper.myLooper() == controllerHandler.looper

    private fun runOnControllerThread(block: (Player) -> Unit) {
        scope.launch { exoplayerLifecycle.whenConnected(block) }
    }

    private fun <T> callOnControllerThread(block: (Player) -> T): T? {
        if (isOnControllerThread()) {
            return exoPlayer?.let(block)
        }

        val task = FutureTask<T?> {
            exoPlayer?.let(block)
        }
        controllerHandler.post(task)
        return task.get()
    }

    val currentDuration: Double?
        get() {
            return callOnControllerThread {
                it.duration / 1000.0
            }
        }

    val elapsed: Double?
        get() {
            return callOnControllerThread {
                it.currentPosition / 1000.0
            }
        }

    val activeTrackDownloadedBytes: Long?
        get() {
            return callOnControllerThread {
                it.bufferedPercentage.toLong()
            }
        }

    val activeTrackTotalBytes: Long?
        get() {
            return callOnControllerThread {
                100L
            }
        }

    var volume: Float
        get() {
            return callOnControllerThread {
                it.deviceVolume / 100.0f
            } ?: 0.0f
        }
        set(newValue) {
            runOnControllerThread {
                it.setDeviceVolume((newValue * 100).toInt(), 0)
            }
        }

    fun setRepeatMode(repeatMode: Int) {
        runOnControllerThread {
            it.repeatMode = when (repeatMode) {
                2 -> Player.REPEAT_MODE_ONE
                3 -> Player.REPEAT_MODE_ALL
                else -> Player.REPEAT_MODE_OFF
            }
        }
    }

    fun setShuffleMode(shuffleMode: Int) {
        runOnControllerThread {
            it.shuffleModeEnabled = shuffleMode == 2
        }
    }

    internal var _currentState: RelistenPlaybackState? = null
    var currentState: RelistenPlaybackState
        get() {
            return _currentState ?: RelistenPlaybackState.Stopped
        }
        set(newValue) {
            val dispatchUpdate = _currentState != newValue

            _currentState = newValue

            if (dispatchUpdate) {
                emitPlaybackSnapshot(checkpoint = newValue != RelistenPlaybackState.Playing)
                delegate?.playbackStateChanged(this@RelistenGaplessAudioPlayer, newValue)
            }
        }

    fun play(streamable: RelistenGaplessStreamable, startingAtMs: Long? = null) {
        runOnControllerThread { controller ->
            val stream = streamManagement.buildStream(streamable)
            activeStream = stream
            // Keep the prepared successor when restarting a track, but never
            // reinsert it after the user explicitly picks that successor.
            if (nextStream?.streamable?.identifier == streamable.identifier) nextStream = null
            val items = listOfNotNull(stream.mediaItem, nextStream?.mediaItem)
            controller.setMediaItems(items, 0, startingAtMs ?: 0L)
            controller.prepare()
            controller.play()
            playbackUpdates.startUpdates()
        }
    }

    fun setNextStream(streamable: RelistenGaplessStreamable?) {
        runOnControllerThread { exoplayer ->
            if (nextStream?.streamable?.identifier == streamable?.identifier) return@runOnControllerThread
            val successor = streamable?.let(streamManagement::buildStream)
            nextStream = successor
            val first = exoplayer.currentMediaItemIndex + 1
            if (first <= exoplayer.mediaItemCount) {
                exoplayer.replaceMediaItems(first, exoplayer.mediaItemCount, listOfNotNull(successor?.mediaItem))
            }
        }
    }

    @OptIn(UnstableApi::class)
    fun resume() {
        // Re-prepare after an error and restart after the end, like a play button.
        runOnControllerThread(Util::handlePlayButtonAction)
    }

    fun pause() {
        runOnControllerThread {
            it.pause()
            emitPlaybackSnapshot(checkpoint = true)
        }
    }

    fun stop() {
        runOnControllerThread {
            emitPlaybackSnapshot(checkpoint = true)
            it.stop()
            it.clearMediaItems()
            nextStream = null
            activeStream = null
        }
    }

    fun teardown() {
        scope.launch {
            emitPlaybackSnapshot(checkpoint = true)
            exoplayerLifecycle.maybeTearDownExoPlayer()
            scope.cancel()
        }
    }

    fun next() {
        runOnControllerThread {
            if (nextStream != null && it.hasNextMediaItem()) it.seekToNextMediaItem()
        }
    }

    fun seekTo(percent: Double) = seek { durationMs ->
        if (durationMs > 0) (percent * durationMs).toLong() else null
    }

    fun seekToTime(timeMs: Long) = seek { timeMs }

    private fun seek(positionMs: (Long) -> Long?) {
        runOnControllerThread { player ->
            if (activeStream == null) return@runOnControllerThread

            val duration = player.duration
            val target = positionMs(duration) ?: return@runOnControllerThread
            // Media3 reports a negative duration until metadata is available.
            if (duration > 0 && target >= duration && nextStream != null && player.hasNextMediaItem()) {
                player.seekToNextMediaItem()
            } else {
                player.seekTo(target)
            }
        }
    }

    fun prepareAudioSession() {
        // What does this mean on Android? MediaSession APIs?
    }
}
