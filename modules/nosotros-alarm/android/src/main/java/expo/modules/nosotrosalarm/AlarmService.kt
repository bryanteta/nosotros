package expo.modules.nosotrosalarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Suena como un despertador: MediaPlayer por el canal de ALARMA, que el modo
 * silencio de MIUI / One UI no bloquea (a diferencia del sonido de una notificación).
 * Corre como servicio en primer plano para que siga sonando con la app cerrada.
 */
class AlarmService : Service() {
  companion object {
    private const val TAG = "NosotrosAlarm"
    private const val ACTION_START = "expo.modules.nosotrosalarm.START"
    private const val ACTION_STOP = "expo.modules.nosotrosalarm.STOP"
    private const val CHANNEL_ID = "nosotros_alarm_ringing"
    private const val NOTIFICATION_ID = 7070
    /** Canal de las notificaciones push de "estoy afuera" (se ocultan para no duplicar). */
    private const val PUSH_CHANNEL_ID = "outside_alarm"
    private const val MAX_RING_MS = 60_000L

    @Volatile
    var ringing = false
      private set

    /** Lo que suena si no se pudo arrancar el servicio (sin servicio en primer plano). */
    private var fallback: Ringer? = null

    fun start(context: Context, title: String, body: String): Boolean {
      val intent = Intent(context, AlarmService::class.java)
        .setAction(ACTION_START)
        .putExtra("title", title)
        .putExtra("body", body)
      return try {
        ContextCompat.startForegroundService(context, intent)
        true
      } catch (e: Exception) {
        // Android puede negar el servicio desde segundo plano: al menos sonar un rato
        Log.w(TAG, "No se pudo iniciar el servicio, sonando sin él", e)
        fallback?.stop()
        fallback = Ringer(context.applicationContext).also { it.start() }
        Handler(Looper.getMainLooper()).postDelayed({ fallback?.stop(); fallback = null }, MAX_RING_MS)
        false
      }
    }

    fun stop(context: Context) {
      fallback?.stop()
      fallback = null
      context.stopService(Intent(context, AlarmService::class.java))
      ringing = false
    }
  }

  private var ringer: Ringer? = null
  private val handler = Handler(Looper.getMainLooper())
  private val autoStop = Runnable { stopSelf() }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopSelf()
      return START_NOT_STICKY
    }
    val title = intent?.getStringExtra("title") ?: "Tu pareja está afuera"
    val body = intent?.getStringExtra("body") ?: "Te está esperando en la puerta"

    ensureChannel()
    val notification = buildNotification(title, body)
    try {
      ServiceCompat.startForeground(
        this,
        NOTIFICATION_ID,
        notification,
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0,
      )
    } catch (e: Exception) {
      Log.w(TAG, "startForeground falló", e)
    }

    if (ringer == null) {
      ringer = Ringer(this).also { it.start() }
    }
    ringing = true
    hidePushDuplicates()
    // Por si la push visible llega un poco después que el aviso de datos
    handler.postDelayed({ hidePushDuplicates() }, 3_000)
    handler.removeCallbacks(autoStop)
    handler.postDelayed(autoStop, MAX_RING_MS)
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    handler.removeCallbacksAndMessages(null)
    ringer?.stop()
    ringer = null
    ringing = false
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    super.onDestroy()
  }

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(NotificationManager::class.java)
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    val channel = NotificationChannel(CHANNEL_ID, "Estoy afuera (sonando)", NotificationManager.IMPORTANCE_HIGH).apply {
      description = "Aviso mientras suena la alarma de \"estoy afuera\""
      setSound(null, null) // el sonido lo pone el reproductor de alarma
      enableVibration(false)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    manager.createNotificationChannel(channel)
  }

  private fun buildNotification(title: String, body: String): Notification {
    val immutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
    val launch = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
    val open = launch?.let {
      PendingIntent.getActivity(this, 1, it, PendingIntent.FLAG_UPDATE_CURRENT or immutable)
    }
    val stop = PendingIntent.getService(
      this,
      2,
      Intent(this, AlarmService::class.java).setAction(ACTION_STOP),
      PendingIntent.FLAG_UPDATE_CURRENT or immutable,
    )
    val icon = applicationInfo.icon.takeIf { it != 0 } ?: android.R.drawable.ic_lock_idle_alarm
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(icon)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setColor(0xFFE26D74.toInt())
      .setOngoing(true)
      .setAutoCancel(true)
      .setContentIntent(open)
      .apply { if (open != null) addAction(0, "Abrir y contestar", open) }
      .addAction(0, "Silenciar", stop)
      .build()
  }

  private fun hidePushDuplicates() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    try {
      val manager = getSystemService(NotificationManager::class.java)
      manager.activeNotifications
        .filter { it.notification.channelId == PUSH_CHANNEL_ID }
        .forEach { manager.cancel(it.tag, it.id) }
    } catch (e: Exception) {
      Log.w(TAG, "No se pudieron ocultar duplicados", e)
    }
  }
}

/** Reproduce el tono de alarma en bucle a todo volumen y vibra; restaura el volumen al parar. */
internal class Ringer(private val context: Context) {
  private var player: MediaPlayer? = null
  private var previousVolume: Int? = null

  fun start() {
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    try {
      previousVolume = audio.getStreamVolume(AudioManager.STREAM_ALARM)
      audio.setStreamVolume(AudioManager.STREAM_ALARM, audio.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0)
    } catch (e: Exception) {
      Log.w("NosotrosAlarm", "No se pudo subir el volumen de alarma", e)
    }

    val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
      ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
      ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
    val attributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_ALARM)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()
    try {
      player = MediaPlayer().apply {
        setAudioAttributes(attributes)
        setDataSource(context, uri)
        isLooping = true
        prepare()
        start()
      }
    } catch (e: Exception) {
      Log.w("NosotrosAlarm", "No se pudo reproducir la alarma", e)
    }

    try {
      val pattern = longArrayOf(0, 1000, 500)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        vibrator()?.vibrate(VibrationEffect.createWaveform(pattern, 0), attributes)
      } else {
        @Suppress("DEPRECATION")
        vibrator()?.vibrate(pattern, 0)
      }
    } catch (e: Exception) {
      Log.w("NosotrosAlarm", "No se pudo vibrar", e)
    }
  }

  fun stop() {
    try {
      player?.stop()
    } catch (_: Exception) {
    }
    player?.release()
    player = null
    try {
      vibrator()?.cancel()
    } catch (_: Exception) {
    }
    previousVolume?.let {
      try {
        (context.getSystemService(Context.AUDIO_SERVICE) as AudioManager)
          .setStreamVolume(AudioManager.STREAM_ALARM, it, 0)
      } catch (_: Exception) {
      }
    }
    previousVolume = null
  }

  private fun vibrator(): Vibrator? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
    } else {
      @Suppress("DEPRECATION")
      context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
    }
}
