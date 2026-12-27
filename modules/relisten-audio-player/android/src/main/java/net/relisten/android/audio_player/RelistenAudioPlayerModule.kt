package net.relisten.android.audio_player

import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.LifecycleEventListener
import io.github.expo.modules.v2.Event
import io.github.expo.modules.v2.ExpoModule
import io.github.expo.modules.v2.JS
import io.github.expo.modules.v2.Module
import io.github.expo.modules.v2.Record
import io.github.expo.modules.v2.async.Promise
import io.github.expo.modules.v2.react.reactContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import net.relisten.android.audio_player.gapless.RelistenGaplessAudioPlayer
import net.relisten.android.audio_player.gapless.RelistenGaplessAudioPlayerDelegate
import net.relisten.android.audio_player.gapless.RelistenGaplessStreamable
import net.relisten.android.audio_player.gapless.RelistenPlaybackState
import net.relisten.android.audio_player.gapless.internal.RelistenPlaybackError
import java.net.URL

@Record
data class RelistenStreamable(
    val url: URL? = null,
    val identifier: String? = null,
    val cacheKey: String? = null,
    val title: String? = null,
    val albumTitle: String? = null,
    val albumArt: String? = null,
    val artist: String? = null,
    val downloadDestination: URL? = null,
    val startMs: Double? = null,
    val endMs: Double? = null,
) {

    fun toGaplessStreamable(): RelistenGaplessStreamable? {
        if (url != null && identifier != null && cacheKey != null && title != null && albumTitle != null && albumArt != null && artist != null) {
            return RelistenGaplessStreamable(
                url,
                identifier,
                cacheKey,
                title,
                artist,
                albumTitle,
                albumArt,
                downloadDestination,
                startMs = startMs?.toLong(),
                endMs = endMs?.toLong(),
            )
        }

        return null
    }
}

/** `RelistenRemoteOutputState` from index.ts. */
@Record
data class RelistenRemoteOutputRecord(
    val generation: Long = 0,
    val playing: Boolean = false,
    val title: String = "",
    val artist: String = "",
    val albumTitle: String = "",
    val albumArt: String? = null,
    val durationSeconds: Double? = null,
    val elapsedSeconds: Double? = null,
    val observedAtMs: Double = 0.0,
) {

    internal fun toState(): RemoteOutputState {
        return RemoteOutputState(
            generation = generation,
            playing = playing,
            title = title,
            artist = artist,
            albumTitle = albumTitle,
            albumArt = albumArt,
            durationSeconds = durationSeconds,
            elapsedSeconds = elapsedSeconds,
            observedAtMs = observedAtMs.toLong()
        )
    }
}

@ExpoModule("RelistenAudioPlayer")
class RelistenAudioPlayerModule : Module(), RelistenGaplessAudioPlayerDelegate, LifecycleEventListener {
    private val preview = ClipPreview()
    private val mainHandler = Handler(Looper.getMainLooper())
    private var inBackground = false
    private val remoteControlListener: RelistenRemoteControlListener =
        RelistenRemoteControlListener { onRemoteControl(it.toEventPayload()) }
    private val outputRoute: RelistenAudioOutputRoute by lazy {
        RelistenAudioOutputRoute(reactContext) { onAudioOutputRouteChanged(it) }
    }

    // The module receives its React context after construction. Bind the service on first use.
    private val playerDelegate = lazy {
        reactContext.addLifecycleEventListener(this)
        RelistenGaplessAudioPlayer(reactContext).also { it.delegate = this }
    }
    private val player by playerDelegate

    @Event(name = "onRemoteControl")
    private val onRemoteControl = event<Map<String, Any?>>(
        onStartObserving = { RelistenRemoteControlEvents.addListener(remoteControlListener) },
        onStopObserving = { RelistenRemoteControlEvents.removeListener(remoteControlListener) }
    )

    @Event(name = "onAudioOutputRouteChanged")
    private val onAudioOutputRouteChanged = event<Map<String, Any>>(
        onStartObserving = { outputRoute.start() },
        onStopObserving = { outputRoute.stop() }
    )

    @Event(name = "onPlaybackSnapshot")
    private val onPlaybackSnapshot = event<Map<String, Any?>>()

    @Event(name = "onError")
    private val onError = event<Map<String, Any?>>()

    @Event(name = "onPlaybackStateChanged")
    private val onPlaybackStateChanged = event<Map<String, Any?>>()

    @Event(name = "onPlaybackProgressChanged")
    private val onPlaybackProgressChanged = event<Map<String, Any?>>()

    @Event(name = "onDownloadProgressChanged")
    private val onDownloadProgressChanged = event<Map<String, Any?>>()

    @Event(name = "onTrackChanged")
    private val onTrackChanged = event<Map<String, Any?>>()

    override fun onHostResume() {
        inBackground = false
    }

    override fun onHostPause() {
        inBackground = true
        preview.stop()
        player.requestPlaybackSnapshot()
    }

    override fun onHostDestroy() = onHostPause()

    override fun onDestroy() {
        mainHandler.post { preview.stop() }
        updateRemoteOutput(null)
        if (playerDelegate.isInitialized()) {
            player.reactContext.removeLifecycleEventListener(this)
            player.delegate = null
            player.teardown()
        }
    }

    @JS
    fun setRemoteOutput(record: RelistenRemoteOutputRecord?) {
        // A remote-only session also needs the playback service binding.
        if (record != null) playerDelegate.value
        updateRemoteOutput(record?.toState())
    }

    @JS
    fun getAudioOutputRoute(): Map<String, Any> = outputRoute.current()

    @JS
    fun previewClip(url: String, startMs: Long, endMs: Long): Promise<Boolean> {
        val context = player.reactContext
        return Promise<Boolean>().also { promise ->
            mainHandler.post {
                if (inBackground || contextOrNull == null) {
                    promise.resolve(false)
                } else {
                    preview.start(context, url, startMs, endMs, promise)
                }
            }
        }
    }

    @JS
    suspend fun clipPreviewPosition(): Long? = withContext(Dispatchers.Main) { preview.positionMs }

    @JS
    suspend fun setClipPreviewPaused(paused: Boolean) = withContext(Dispatchers.Main) {
        preview.setPaused(paused)
    }

    @JS
    suspend fun stopClipPreview() = withContext(Dispatchers.Main) { preview.stop() }

    @JS
    fun currentDuration(): Double? = player.currentDuration

    @JS
    fun currentState(): String = player.currentState.name

    @JS
    fun currentStateStr(): String = currentState()

    @JS
    fun elapsed(): Double? = player.elapsed

    @JS
    fun volume(): Float = player.volume

    @JS
    fun setVolume(newVolume: Float) {
        player.volume = newVolume
    }

    @JS
    fun prepareAudioSession() = player.prepareAudioSession()

    @JS
    suspend fun playbackProgress(): Map<String, Any?> = withContext(Dispatchers.Main) {
        mapOf(
            "playbackProgress" to mapOf("elapsed" to player.elapsed, "duration" to player.currentDuration),
            "activeTrackDownloadProgress" to mapOf(
                "forActiveTrack" to true,
                "downloadedBytes" to player.activeTrackDownloadedBytes,
                "totalBytes" to player.activeTrackTotalBytes,
            )
        )
    }

    @JS
    suspend fun play(streamable: RelistenStreamable, startingAtMs: Long?) {
        val stream = streamable.toGaplessStreamable() ?: return
        withContext(Dispatchers.Main) { player.play(stream, startingAtMs) }
    }

    @JS
    fun setNextStream(streamable: RelistenStreamable?) {
        player.setNextStream(if (streamable == null) null else streamable.toGaplessStreamable() ?: return)
    }

    @JS
    fun setRepeatMode(repeatMode: Int) = player.setRepeatMode(repeatMode)

    @JS
    fun setShuffleMode(shuffleMode: Int) = player.setShuffleMode(shuffleMode)

    @JS
    suspend fun resume() = withContext(Dispatchers.Main) { player.resume() }

    @JS
    suspend fun pause() = withContext(Dispatchers.Main) { player.pause() }

    @JS
    suspend fun stop() = withContext(Dispatchers.Main) { player.stop() }

    @JS
    suspend fun next() = withContext(Dispatchers.Main) { player.next() }

    @JS
    suspend fun seekTo(pct: Double) = withContext(Dispatchers.Main) { player.seekTo(pct) }

    @JS
    suspend fun seekToTime(timeMs: Long) = withContext(Dispatchers.Main) { player.seekToTime(timeMs) }

    /** The media session lives on the main thread; the playback service applies the state there. */
    private fun updateRemoteOutput(state: RemoteOutputState?) {
        mainHandler.post {
            RelistenRemoteOutput.update(state)
        }
    }

    override fun errorStartingStream(
        player: RelistenGaplessAudioPlayer,
        error: RelistenPlaybackError,
        forStreamable: RelistenGaplessStreamable
    ) {
        onError(
            mapOf(
                "error" to error.toEventPayload(),
                "identifier" to forStreamable.identifier,
            )
        )
    }

    override fun playbackSnapshot(player: RelistenGaplessAudioPlayer, snapshot: Map<String, Any?>) {
        onPlaybackSnapshot(snapshot)
    }

    override fun playbackStateChanged(
        player: RelistenGaplessAudioPlayer,
        newPlaybackState: RelistenPlaybackState
    ) {
        if (newPlaybackState == RelistenPlaybackState.Playing) {
            mainHandler.post { preview.stop() }
        }
        onPlaybackStateChanged(
            mapOf(
                "newPlaybackState" to newPlaybackState.toString(),
            )
        )
    }

    override fun playbackProgressChanged(
        player: RelistenGaplessAudioPlayer,
        elapsed: Double?,
        duration: Double?
    ) {
        onPlaybackProgressChanged(
            mapOf(
                "elapsed" to elapsed,
                "duration" to duration,
            )
        )
    }

    override fun downloadProgressChanged(
        player: RelistenGaplessAudioPlayer,
        forActiveTrack: Boolean,
        downloadedBytes: Long,
        totalBytes: Long
    ) {
        onDownloadProgressChanged(
            mapOf(
                "forActiveTrack" to forActiveTrack,
                "downloadedBytes" to downloadedBytes,
                "totalBytes" to totalBytes,
            )
        )
    }

    override fun trackChanged(
        player: RelistenGaplessAudioPlayer,
        previousStreamable: RelistenGaplessStreamable?,
        currentStreamable: RelistenGaplessStreamable?
    ) {
        onTrackChanged(
            mapOf(
                "previousIdentifier" to previousStreamable?.identifier,
                "currentIdentifier" to currentStreamable?.identifier,
            )
        )
    }

    override fun audioSessionWasSetup(player: RelistenGaplessAudioPlayer) {

    }
}
