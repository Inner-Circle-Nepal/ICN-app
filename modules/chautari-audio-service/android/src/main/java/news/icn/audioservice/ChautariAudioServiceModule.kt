package news.icn.audioservice

import android.content.Context
import android.content.Intent
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * JS face of [ChautariAudioService]: show it when a Chautari room connects,
 * update it when the reader's role or mic changes, stop it when they leave.
 * The tray's buttons come back as `onAction` events: { action: "mute" |
 * "unmute" | "leave" }.
 */
class ChautariAudioServiceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ChautariAudioService")

    Events("onAction")

    OnCreate {
      ChautariAudioService.actionListener = { action ->
        sendEvent("onAction", mapOf("action" to action))
      }
    }

    OnDestroy {
      ChautariAudioService.actionListener = null
    }

    /** The first version: title and whether they're on stage. */
    Function("start") { title: String, speaking: Boolean ->
      val context = appContext.reactContext ?: return@Function false
      startService(context, title, null, speaking, false, null)
    }

    /** Title, the line under it, stage and mic, and the room's banner (or null). */
    Function("show") { title: String, line: String, speaking: Boolean, micOn: Boolean, bannerUrl: String? ->
      val context = appContext.reactContext ?: return@Function false
      startService(context, title, line, speaking, micOn, bannerUrl)
    }

    Function("stop") {
      val context = appContext.reactContext ?: return@Function null
      context.stopService(Intent(context, ChautariAudioService::class.java))
      null
    }
  }

  private fun startService(
    context: Context,
    title: String,
    line: String?,
    speaking: Boolean,
    micOn: Boolean,
    bannerUrl: String?,
  ): Boolean {
    val intent = Intent(context, ChautariAudioService::class.java)
      .putExtra(ChautariAudioService.EXTRA_TITLE, title)
      .putExtra(ChautariAudioService.EXTRA_SPEAKING, speaking)
      .putExtra(ChautariAudioService.EXTRA_MIC_ON, micOn)
      .putExtra(ChautariAudioService.EXTRA_LINE, line)
      .putExtra(ChautariAudioService.EXTRA_BANNER_URL, bannerUrl)
    return try {
      if (ChautariAudioService.running) {
        // Already in the foreground: an update, allowed from the background.
        context.startService(intent)
      } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
      true
    } catch (e: Exception) {
      // Android 12+ refuses to start a foreground service from the
      // background. The room keeps working while the app is open.
      false
    }
  }
}
