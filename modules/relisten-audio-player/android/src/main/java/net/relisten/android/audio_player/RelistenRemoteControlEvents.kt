package net.relisten.android.audio_player

import java.util.concurrent.CopyOnWriteArraySet

/**
 * A system media command that JavaScript handles. Mirrors `RelistenRemoteControlEvent` in
 * index.ts: `generation` is set only in remote mode, and `positionSeconds` only for `seek`.
 */
data class RelistenRemoteControlEvent(
    val method: String,
    val generation: Long? = null,
    val positionSeconds: Double? = null
) {
    fun toEventPayload(): Map<String, Any> {
        val payload = mutableMapOf<String, Any>("method" to method)

        generation?.let { payload["generation"] = it.toDouble() }
        positionSeconds?.let { payload["positionSeconds"] = it }

        return payload
    }
}

fun interface RelistenRemoteControlListener {
    fun onRemoteControl(event: RelistenRemoteControlEvent)
}

object RelistenRemoteControlEvents {
    private val listeners = CopyOnWriteArraySet<RelistenRemoteControlListener>()

    fun addListener(listener: RelistenRemoteControlListener) {
        listeners.add(listener)
    }

    fun removeListener(listener: RelistenRemoteControlListener) {
        listeners.remove(listener)
    }

    fun emit(method: String): Boolean {
        return emit(RelistenRemoteControlEvent(method))
    }

    /** Returns false when no JavaScript module is listening, so the caller can fall back. */
    fun emit(event: RelistenRemoteControlEvent): Boolean {
        listeners.forEach { listener ->
            listener.onRemoteControl(event)
        }

        return listeners.isNotEmpty()
    }
}
