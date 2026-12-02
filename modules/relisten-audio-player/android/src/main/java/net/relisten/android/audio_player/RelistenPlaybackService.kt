@file:UnstableApi

package net.relisten.android.audio_player

import android.app.ActivityManager
import android.app.PendingIntent
import android.content.Intent
import android.util.Log
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.util.EventLogger
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaLibraryService.MediaLibrarySession
import androidx.media3.session.MediaSession
import com.facebook.react.ReactApplication

// Keep this service as wiring only; Android Auto browse behavior lives in RelistenMediaLibrary.
class RelistenPlaybackService : MediaLibraryService() {
    private var mediaSession: MediaLibrarySession? = null
    private var playbackTask: RelistenPlaybackTask? = null
    private var remoteOutputMode: RelistenRemoteOutputMode? = null
    private var localPlaybackActive = false
    var exoPlayer: ExoPlayer? = null

    override fun onCreate() {
        super.onCreate()

        playbackTask = RelistenPlaybackTask(checkNotNull((application as ReactApplication).reactHost))
        val activityManager = getSystemService(ActivityManager::class.java)
        val player = ExoPlayer.Builder(this)
            .setLoadControl(
                RelistenLoadControl(
                    maxHeapBytes = Runtime.getRuntime().maxMemory(),
                    isLowRamDevice = activityManager?.isLowRamDevice ?: true
                )
            )
            .setHandleAudioBecomingNoisy(true)
            // Headless JS enables background timers; the CPU wake lock keeps playback
            // and JS queue/checkpoint work runnable with the screen off. ExoPlayer
            // releases it on pause/stop. LOCAL avoids an unnecessary Wi-Fi lock.
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .build()
        player.addListener(object : Player.Listener {
            override fun onEvents(player: Player, events: Player.Events) {
                localPlaybackActive = player.playWhenReady &&
                    (player.playbackState == Player.STATE_READY ||
                        player.playbackState == Player.STATE_BUFFERING)
                updatePlaybackTask()
            }
        })
        player.setAudioAttributes(relistenAudioAttributes(), true)
        player.addAnalyticsListener(EventLogger())

        val controllerOrigin = RelistenControllerOrigin(
            appPackageName = packageName,
            currentControllerProvider = { mediaSession?.getControllerForCurrentRequest() },
            isNotificationController = { controller ->
                mediaSession?.isMediaNotificationController(controller) == true
            }
        )
        val sessionPlayer = RelistenSessionPlayer(player, controllerOrigin)
        // Browse lists local items even while remote mode fronts the session with a room.
        val mediaLibrary = RelistenMediaLibrary(sessionProvider = { mediaSession }, localPlayer = sessionPlayer)
        sessionPlayer.addListener(mediaLibrary.playerListener)

        val sessionBuilder = MediaLibrarySession.Builder(
            this,
            sessionPlayer,
            RelistenMediaLibraryCallback(mediaLibrary)
        )
        sessionActivityPendingIntent()?.let { sessionActivity ->
            sessionBuilder.setSessionActivity(sessionActivity)
        }

        val session = sessionBuilder.build()
        mediaSession = session
        exoPlayer = player

        remoteOutputMode = RelistenRemoteOutputMode(
            context = this,
            session = session,
            localSessionPlayer = sessionPlayer,
            localExoPlayer = player,
            controllerOrigin = controllerOrigin,
            onPlayingChanged = ::updatePlaybackTask
        )
        RelistenRemoteOutput.attach { state -> remoteOutputMode?.apply(state) }
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        val player = mediaSession?.player ?: return
        if (!player.playWhenReady || player.mediaItemCount == 0) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        // Return the session to the local player first, so it is the one released below.
        RelistenRemoteOutput.detach()
        remoteOutputMode?.release()
        remoteOutputMode = null

        playbackTask?.close()
        playbackTask = null
        mediaSession?.run {
            player.release()
            release()
        }
        mediaSession = null
        exoPlayer = null
        super.onDestroy()
    }

    override fun onGetSession(
        controllerInfo: MediaSession.ControllerInfo
    ): MediaLibrarySession? {
        Log.i(RELISTEN_AUDIO_PLAYER_LOG_TAG, "media session requested package=${controllerInfo.packageName}")
        return mediaSession
    }

    /**
     * Keeps JavaScript's timers running in the background while anything plays: the local stream,
     * or a remote output that JavaScript has to keep reading.
     */
    private fun updatePlaybackTask() {
        playbackTask?.update(localPlaybackActive || remoteOutputMode?.isPlaying == true)
    }

    private fun relistenAudioAttributes(): AudioAttributes {
        return AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build()
    }

    private fun sessionActivityPendingIntent(): PendingIntent? {
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName) ?: return null
        return PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
    }
}
