package news.icn.audioservice

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Keeps a Chautari room's audio alive while the app is in the background,
 * and shows the room in the system's media player (Android 13+: the player
 * at the top of the notification shade; older: a media notification).
 *
 * It does no audio work itself: LiveKit carries the call. Android requires a
 * foreground service with a visible notification before it lets an app keep
 * playing and, for speakers, keep using the microphone after the screen
 * locks or the reader switches apps. That notification is a MediaStyle one
 * on a MediaSession, like a music app's: the room's banner (or the ICN tray
 * artwork), its title, a line saying how you're in it, and buttons for
 * Mute / Unmute (on stage only) and Leave. The buttons are sent to JS as
 * `onAction` events ("mute", "unmute", "leave"), which the room acts on.
 */
class ChautariAudioService : Service() {
  private var session: MediaSession? = null
  private var title = "Chautari"
  private var line = ""
  private var speaking = false
  private var micOn = false
  private var bannerUrl: String? = null
  private var loadedBannerUrl: String? = null
  private var banner: Bitmap? = null
  private var fallbackArt: Bitmap? = null
  private var foreground = false
  /** Started with the microphone type (speakers), so it can record in the background. */
  private var foregroundWithMic = false
  private val worker: ExecutorService = Executors.newSingleThreadExecutor()
  private val main = Handler(Looper.getMainLooper())

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    running = true
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_MUTE -> {
        emit("mute")
        return START_NOT_STICKY
      }
      ACTION_UNMUTE -> {
        emit("unmute")
        return START_NOT_STICKY
      }
      ACTION_LEAVE -> {
        emit("leave")
        return START_NOT_STICKY
      }
    }

    title = intent?.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() } ?: "Chautari"
    speaking = intent?.getBooleanExtra(EXTRA_SPEAKING, false) ?: false
    micOn = intent?.getBooleanExtra(EXTRA_MIC_ON, false) ?: false
    line = intent?.getStringExtra(EXTRA_LINE)?.takeIf { it.isNotBlank() }
      ?: if (speaking) "On stage" else "Listening live"
    bannerUrl = intent?.getStringExtra(EXTRA_BANNER_URL)?.takeIf { it.isNotBlank() }

    updateSession()
    val notification = buildNotification()
    if (!foreground || (speaking && !foregroundWithMic)) {
      // First start, or a listener just came on stage: (re)declare the
      // types, adding the microphone. Allowed while the app is in use,
      // which is when people are brought on stage.
      goForeground(notification)
      foreground = true
    } else {
      notificationManager().notify(NOTIFICATION_ID, notification)
    }
    loadBannerIfNeeded()
    return START_NOT_STICKY
  }

  private fun goForeground(notification: Notification) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val micAllowed = speaking && checkSelfPermission(Manifest.permission.RECORD_AUDIO) ==
        PackageManager.PERMISSION_GRANTED
      val playback = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
      val withMic = playback or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
      try {
        startForeground(NOTIFICATION_ID, notification, if (micAllowed) withMic else playback)
        foregroundWithMic = micAllowed
      } catch (e: Exception) {
        // The microphone type is refused when Android thinks the app is not
        // in use; listening in the background still works.
        try {
          startForeground(NOTIFICATION_ID, notification, playback)
        } catch (_: Exception) {
          stopSelf()
        }
      }
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  /** Swiping the app away ends the call, so the notification goes too. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    stopSelf()
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    running = false
    session?.isActive = false
    session?.release()
    session = null
    worker.shutdownNow()
    super.onDestroy()
  }

  /* ------------------------------------------------------------ session */

  private fun ensureSession(): MediaSession {
    session?.let { return it }
    val s = MediaSession(this, "ChautariRoom")
    s.setCallback(object : MediaSession.Callback() {
      override fun onCustomAction(action: String, extras: Bundle?) {
        emit(action)
      }
    })
    tapIntent()?.let { s.setSessionActivity(it) }
    s.isActive = true
    session = s
    return s
  }

  private fun updateSession() {
    val s = ensureSession()
    val art = banner ?: fallback()
    s.setMetadata(
      MediaMetadata.Builder()
        .putString(MediaMetadata.METADATA_KEY_TITLE, title)
        .putString(MediaMetadata.METADATA_KEY_ARTIST, line)
        .putString(MediaMetadata.METADATA_KEY_ALBUM, ALBUM)
        .putString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE, title)
        .putString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, line)
        .apply {
          if (art != null) {
            putBitmap(MediaMetadata.METADATA_KEY_ART, art)
            putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art)
          }
        }
        .build()
    )
    // A live room: playing, no position, no seek bar; only our buttons.
    val state = PlaybackState.Builder()
      .setState(PlaybackState.STATE_PLAYING, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f)
      .setActions(0)
    if (speaking) {
      state.addCustomAction(
        if (micOn) {
          PlaybackState.CustomAction.Builder(ACTION_MUTE_NAME, "Mute", R.drawable.chautari_ic_mic).build()
        } else {
          PlaybackState.CustomAction.Builder(ACTION_UNMUTE_NAME, "Unmute", R.drawable.chautari_ic_mic_off).build()
        }
      )
    }
    state.addCustomAction(
      PlaybackState.CustomAction.Builder(ACTION_LEAVE_NAME, "Leave", R.drawable.chautari_ic_leave).build()
    )
    s.setPlaybackState(state.build())
  }

  /* -------------------------------------------------------- notification */

  private fun notificationManager() =
    getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

  private fun buildNotification(): Notification {
    val manager = notificationManager()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "Chautari live audio",
        NotificationManager.IMPORTANCE_LOW,
      ).apply {
        description = "Shown while you are in a Chautari conversation"
        setShowBadge(false)
      }
      manager.createNotificationChannel(channel)
    }

    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }

    // Older Android draws these as the notification's buttons; 13+ takes
    // the session's custom actions instead.
    val actions = mutableListOf<Notification.Action>()
    if (speaking) {
      actions += if (micOn) {
        action(R.drawable.chautari_ic_mic, "Mute", ACTION_MUTE)
      } else {
        action(R.drawable.chautari_ic_mic_off, "Unmute", ACTION_UNMUTE)
      }
    }
    actions += action(R.drawable.chautari_ic_leave, "Leave", ACTION_LEAVE)
    actions.forEach { builder.addAction(it) }

    val style = Notification.MediaStyle()
      .setMediaSession(ensureSession().sessionToken)
      .setShowActionsInCompactView(*IntArray(actions.size) { it })

    return builder
      .setContentTitle(title)
      .setContentText(line)
      .setSubText("Chautari")
      .setSmallIcon(smallIcon())
      .setLargeIcon(banner ?: fallback())
      .setStyle(style)
      .setColor(ICN_RED)
      .setOngoing(true)
      .setShowWhen(false)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setCategory(Notification.CATEGORY_TRANSPORT)
      .setContentIntent(tapIntent())
      .build()
  }

  private fun action(icon: Int, label: String, intentAction: String): Notification.Action {
    val intent = Intent(this, ChautariAudioService::class.java).setAction(intentAction)
    val pending = PendingIntent.getService(
      this,
      intentAction.hashCode(),
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    return Notification.Action.Builder(Icon.createWithResource(this, icon), label, pending).build()
  }

  private fun tapIntent(): PendingIntent? {
    val launch = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    } ?: return null
    return PendingIntent.getActivity(
      this,
      0,
      launch,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  /** The app's white ICN mark (made by expo-notifications), else a speaker. */
  private fun smallIcon(): Int {
    val id = resources.getIdentifier("notification_icon", "drawable", packageName)
    return if (id != 0) id else android.R.drawable.ic_lock_silent_mode_off
  }

  /* ------------------------------------------------------------ artwork */

  private fun fallback(): Bitmap? {
    if (fallbackArt == null) {
      fallbackArt = try {
        BitmapFactory.decodeResource(resources, R.drawable.chautari_tray_artwork)
      } catch (_: Exception) {
        null
      }
    }
    return fallbackArt
  }

  /** Fetches the room's banner once per address; the ICN artwork stays if it fails. */
  private fun loadBannerIfNeeded() {
    val url = bannerUrl
    if (url == loadedBannerUrl) return
    loadedBannerUrl = url
    if (url == null) {
      banner = null
      refresh()
      return
    }
    worker.execute {
      val bitmap = download(url)
      main.post {
        if (loadedBannerUrl != url || session == null) return@post
        banner = bitmap
        refresh()
      }
    }
  }

  private fun refresh() {
    if (!foreground) return
    updateSession()
    notificationManager().notify(NOTIFICATION_ID, buildNotification())
  }

  private fun download(url: String): Bitmap? = try {
    val connection = URL(url).openConnection() as HttpURLConnection
    connection.connectTimeout = 6000
    connection.readTimeout = 6000
    connection.instanceFollowRedirects = true
    try {
      val bytes = connection.inputStream.use { it.readBytes() }
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
      var sample = 1
      while (bounds.outWidth / (sample * 2) >= 720 && bounds.outHeight / (sample * 2) >= 360) sample *= 2
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
    } finally {
      connection.disconnect()
    }
  } catch (_: Exception) {
    null
  }

  /* ------------------------------------------------------------- to JS */

  private fun emit(name: String) {
    val action = when (name) {
      ACTION_MUTE, ACTION_MUTE_NAME -> "mute"
      ACTION_UNMUTE, ACTION_UNMUTE_NAME -> "unmute"
      ACTION_LEAVE, ACTION_LEAVE_NAME -> "leave"
      else -> return
    }
    main.post {
      val listener = actionListener
      if (listener != null) {
        listener(action)
      } else if (action == "leave") {
        // Nothing in JS to hear it: at least take the notification down.
        stopSelf()
      }
    }
  }

  companion object {
    const val EXTRA_TITLE = "title"
    const val EXTRA_SPEAKING = "speaking"
    const val EXTRA_MIC_ON = "micOn"
    const val EXTRA_LINE = "line"
    const val EXTRA_BANNER_URL = "bannerUrl"
    private const val ACTION_MUTE = "news.icn.audioservice.MUTE"
    private const val ACTION_UNMUTE = "news.icn.audioservice.UNMUTE"
    private const val ACTION_LEAVE = "news.icn.audioservice.LEAVE"
    private const val ACTION_MUTE_NAME = "mute"
    private const val ACTION_UNMUTE_NAME = "unmute"
    private const val ACTION_LEAVE_NAME = "leave"
    private const val ALBUM = "Chautari · Inner Circle Nepal"
    private const val ICN_RED = 0xFFDB0A12.toInt()
    private const val CHANNEL_ID = "chautari-live-audio"
    private const val NOTIFICATION_ID = 4107

    /** Whether the service exists (then updates need no foreground start). */
    @Volatile
    var running = false

    /** Set by the module while JS is there to hear the tray's buttons. */
    @Volatile
    var actionListener: ((String) -> Unit)? = null
  }
}
