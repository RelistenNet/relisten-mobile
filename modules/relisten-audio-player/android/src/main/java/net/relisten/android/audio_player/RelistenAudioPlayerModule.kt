package net.relisten.android.audio_player

import android.os.Handler
import android.os.Looper
import android.util.Log
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import kotlinx.coroutines.launch
import net.relisten.android.audio_player.gapless.RelistenGaplessAudioPlayer
import net.relisten.android.audio_player.gapless.RelistenGaplessAudioPlayerDelegate
import net.relisten.android.audio_player.gapless.RelistenGaplessStreamable
import net.relisten.android.audio_player.gapless.RelistenPlaybackState
import net.relisten.android.audio_player.gapless.internal.RelistenPlaybackError
import java.net.URL

class RelistenStreamable : Record {
    @Field
    var url: URL? = null

    @Field
    var identifier: String? = null

    @Field
    var cacheKey: String? = null

    @Field
    var title: String? = null

    @Field
    var albumTitle: String? = null

    @Field
    var albumArt: String? = null

    @Field
    var artist: String? = null

    @Field
    var downloadDestination: URL? = null

    /** The part of the file to play, in ms into the file; absent ends are the file's own. */
    @Field
    var startMs: Double? = null

    @Field
    var endMs: Double? = null

    fun toGaplessStreamable(): RelistenGaplessStreamable? {
        if (url != null && identifier != null && cacheKey != null && title != null && albumTitle != null && albumArt != null && artist != null) {
            return RelistenGaplessStreamable(
                url!!,
                identifier!!,
                cacheKey!!,
                title!!,
                artist!!,
                albumTitle!!,
                albumArt!!,
                downloadDestination,
                startMs = startMs?.toLong(),
                endMs = endMs?.toLong(),
            )
        }

        return null
    }
}

/** `RelistenRemoteOutputState` from index.ts. */
class RelistenRemoteOutputRecord : Record {
    @Field
    var generation: Long = 0

    @Field
    var playing: Boolean = false

    @Field
    var title: String = ""

    @Field
    var artist: String = ""

    @Field
    var albumTitle: String = ""

    @Field
    var albumArt: String? = null

    @Field
    var durationSeconds: Double? = null

    @Field
    var elapsedSeconds: Double? = null

    @Field
    var observedAtMs: Double = 0.0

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

class RelistenAudioPlayerModule : Module(), RelistenGaplessAudioPlayerDelegate {
    var player: RelistenGaplessAudioPlayer? = null
    private var outputRoute: RelistenAudioOutputRoute? = null
    private val preview = ClipPreview()
    private var inBackground = false
    private val mainHandler = Handler(Looper.getMainLooper())
    private val remoteControlListener = RelistenRemoteControlListener { event ->
        if (player == null) {
            return@RelistenRemoteControlListener
        }

        sendEvent("onRemoteControl", event.toEventPayload())
    }

    // Each module class must implement the definition function. The definition consists of components
    // that describes the module's functionality and behavior.
    // See https://docs.expo.dev/modules/module-api for more details about available components.
    override fun definition() = ModuleDefinition {
        // Sets the name of the module that JavaScript code will use to refer to the module. Takes a string as an argument.
        // Can be inferred from module' class name, but it's recommended to set it explicitly for clarity.
        // The module will be accessible from requireNativeModule('RelistenAudioPlayer') -> JavaScript.
        Name("RelistenAudioPlayer")

        OnCreate {
            player = RelistenGaplessAudioPlayer(appContext)
            player?.delegate = this@RelistenAudioPlayerModule
            RelistenRemoteControlEvents.addListener(remoteControlListener)

            // The route is reported before the first Play and while paused, like on iOS.
            outputRoute = appContext.reactContext?.let { context ->
                RelistenAudioOutputRoute(context) { route ->
                    sendEvent("onAudioOutputRouteChanged", route)
                }
            }
            outputRoute?.start()
        }

        OnDestroy {
            mainHandler.post { preview.stop() }
            val thisPlayer = player
            RelistenRemoteControlEvents.removeListener(remoteControlListener)
            // A reloaded JavaScript runtime re-sends the state if it still controls a room; until
            // then, nothing could answer the room's controls.
            setRemoteOutput(null)
            outputRoute?.stop()
            outputRoute = null

            if (thisPlayer != null) {
                thisPlayer.stop()
                thisPlayer.teardown()
            }

            player = null
        }

        Events("onPlaybackSnapshot", "onError", "onPlaybackStateChanged", "onPlaybackProgressChanged", "onDownloadProgressChanged", "onTrackChanged", "onRemoteControl", "onAudioOutputRouteChanged")

        Function("setRemoteOutput") { record: RelistenRemoteOutputRecord? ->
            setRemoteOutput(record?.toState())
        }

        Function("getAudioOutputRoute") {
            outputRoute?.current() ?: mapOf("name" to "", "isExternal" to false, "kind" to "builtIn")
        }

        OnActivityEntersForeground { inBackground = false }
        OnActivityEntersBackground {
            inBackground = true
            preview.stop()
            player?.requestPlaybackSnapshot()
        }

        AsyncFunction("previewClip") { url: String, startMs: Long, endMs: Long, promise: Promise ->
            val context = appContext.reactContext
            if (inBackground || context == null || player == null) {
                promise.resolve(false)
            } else {
                preview.start(context, url, startMs, endMs, promise)
            }
        }.runOnQueue(Queues.MAIN)

        AsyncFunction("clipPreviewPosition") { preview.positionMs }.runOnQueue(Queues.MAIN)

        AsyncFunction("setClipPreviewPaused") { paused: Boolean ->
            preview.setPaused(paused)
        }.runOnQueue(Queues.MAIN)

        AsyncFunction("stopClipPreview") { preview.stop() }.runOnQueue(Queues.MAIN)

        Function("currentDuration") {
            return@Function player?.currentDuration
        }

        Function("currentState") {
            return@Function player?.currentState ?: RelistenPlaybackState.Stopped
        }

        Function("currentStateStr") {
            return@Function (player?.currentState ?: RelistenPlaybackState.Stopped).toString()
        }

        Function("elapsed") {
            return@Function player?.elapsed
        }

        Function("volume") {
            return@Function player?.volume ?: 0.0
        }

        Function("setVolume") { newVolume: Float ->
            player?.volume = newVolume
        }

        Function("prepareAudioSession") {
            player?.prepareAudioSession()
        }

        AsyncFunction("playbackProgress") { promise: Promise ->
            player?.scope?.launch {
                val player = player

                if (player == null) {
                    promise.resolve(hashMapOf("playbackProgress" to null))
                    return@launch
                }

                promise.resolve(
                    hashMapOf(
                        "playbackProgress" to hashMapOf(
                            "elapsed" to player.elapsed,
                            "duration" to player.currentDuration,
                        ),
                        "activeTrackDownloadProgress" to hashMapOf(
                            "forActiveTrack" to true,
                            "downloadedBytes" to player.activeTrackDownloadedBytes as Any,
                            "totalBytes" to player.activeTrackTotalBytes as Any,
                        )
                    )
                )
            }
        }

        AsyncFunction("play") { streamable: RelistenStreamable, startingAtMs: Long?, promise: Promise ->
            player?.scope?.launch {
                val gaplessStreamable = streamable.toGaplessStreamable()

                if (gaplessStreamable != null) {
                    Log.d("relisten-audio", "player?.play startingAtMs=$startingAtMs")
                    player?.play(gaplessStreamable, startingAtMs = startingAtMs)
                    Log.d("relisten-audio", "after player?.play")
                }

                Log.d("relisten-audio", "promise.resolve")
                promise.resolve(null)
                Log.d("relisten-audio", "after promise.resolve")
            }
        }

        Function("setNextStream") { streamable: RelistenStreamable? ->
            if (streamable == null) {
                player?.setNextStream(null)
                return@Function
            }

            val gaplessStreamable = streamable.toGaplessStreamable()

            if (gaplessStreamable != null) {
                player?.setNextStream(gaplessStreamable)
            }

            return@Function
        }

        Function("setRepeatMode") { repeatMode: Int ->
            player?.setRepeatMode(repeatMode)
        }

        Function("setShuffleMode") { shuffleMode: Int ->
            player?.setShuffleMode(shuffleMode)
        }

        AsyncFunction("resume") { promise: Promise ->
            player?.scope?.launch {
                player?.resume()
                promise.resolve(null)
            }
        }

        AsyncFunction("pause") { promise: Promise ->
            player?.scope?.launch {
                player?.pause()
                promise.resolve(null)
            }
        }

        AsyncFunction("stop") { promise: Promise ->
            player?.scope?.launch {
                player?.stop()
                promise.resolve(null)
            }
        }

        AsyncFunction("next") { promise: Promise ->
            player?.scope?.launch {
                player?.next()
                promise.resolve(null)
            }
        }

        AsyncFunction("seekTo") { pct: Double, promise: Promise ->
            player?.scope?.launch {
                player?.seekTo(pct)
                promise.resolve(null)
            }
        }

        AsyncFunction("seekToTime") { timeMs: Long, promise: Promise ->
            player?.scope?.launch {
                player?.seekToTime(timeMs)
                promise.resolve(null)
            }
        }
    }

    /** The media session lives on the main thread; the playback service applies the state there. */
    private fun setRemoteOutput(state: RemoteOutputState?) {
        mainHandler.post {
            RelistenRemoteOutput.update(state)
        }
    }

    override fun errorStartingStream(
            player: RelistenGaplessAudioPlayer,
            error: RelistenPlaybackError,
            forStreamable: RelistenGaplessStreamable
    ) {
        if (this.player == null) {
            return
        }

        sendEvent(
            "onError", hashMapOf(
                "error" to error.toEventPayload(),
                "identifier" to forStreamable.identifier,
            )
        )
    }

    override fun playbackSnapshot(player: RelistenGaplessAudioPlayer, snapshot: Map<String, Any?>) {
        if (this.player != null) {
            sendEvent("onPlaybackSnapshot", snapshot)
        }
    }

    override fun playbackStateChanged(
        player: RelistenGaplessAudioPlayer,
        newPlaybackState: RelistenPlaybackState
    ) {
        if (this.player == null) {
            return
        }

        if (newPlaybackState == RelistenPlaybackState.Playing) {
            mainHandler.post { preview.stop() }
        }
        sendEvent(
            "onPlaybackStateChanged", hashMapOf(
                "newPlaybackState" to newPlaybackState.toString(),
            )
        )
    }

    override fun playbackProgressChanged(
        player: RelistenGaplessAudioPlayer,
        elapsed: Double?,
        duration: Double?
    ) {
        if (this.player == null) {
            return
        }

        sendEvent(
            "onPlaybackProgressChanged", hashMapOf(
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
        if (this.player == null) {
            return
        }

        sendEvent(
            "onDownloadProgressChanged", hashMapOf(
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
        if (this.player == null) {
            return
        }

        sendEvent(
            "onTrackChanged", hashMapOf(
                "previousIdentifier" to previousStreamable?.identifier,
                "currentIdentifier" to currentStreamable?.identifier,
            )
        )
    }

    override fun audioSessionWasSetup(player: RelistenGaplessAudioPlayer) {

    }
}
