package expo.modules.calls

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import java.util.Locale

/**
 * The ringing call on Android, while Seixo is closed or in the background:
 * a high-priority notification that Android shows full screen over the lock
 * screen, plays the phone's ringtone and offers Answer and Decline. The
 * counterpart of CallKit's screen on iOS.
 *
 * It knows only the call's id. Who is calling is inside the encrypted offer,
 * which only the app (once open) can read, so the notification says "Seixo
 * call" and the app names the caller when it opens, exactly as iOS does.
 */
object CallNotifications {
  const val EXTRA_CALL_ID = "seixoCallId"
  const val EXTRA_ACTION = "seixoCallAction"
  const val ACTION_ANSWER = "answer"
  const val ACTION_OPEN = "open"
  const val ACTION_DECLINE = "decline"
  /** The caller hung up before it was answered (call-push's second message). */
  const val ACTION_CANCELLED = "cancelled"

  private const val CHANNEL_ID = "seixo_calls"

  /** How long it rings: the caller gives up at about the same time. */
  private const val RING_MS = 40_000L

  fun notificationId(callId: String) = callId.hashCode()

  fun show(context: Context, callId: String) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    ensureChannel(context, manager)
    val text = texts()

    val notification = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(context.applicationInfo.icon)
      .setContentTitle(text.title)
      .setContentText(text.body)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setAutoCancel(false)
      .setTimeoutAfter(RING_MS)
      // Before Android 8 the sound and vibration come from here, not the channel.
      .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE))
      .setVibrate(VIBRATION)
      .setFullScreenIntent(appIntent(context, callId, ACTION_OPEN), true)
      .setContentIntent(appIntent(context, callId, ACTION_OPEN))
      .addAction(0, text.decline, declineIntent(context, callId))
      .addAction(0, text.answer, appIntent(context, callId, ACTION_ANSWER))
      .build()
    // Rings until answered, declined or timed out, not once.
    notification.flags = notification.flags or Notification.FLAG_INSISTENT
    manager.notify(notificationId(callId), notification)
    CallDebugLog.add(context, "notified")
    wakeScreen(context)
    openCallScreen(context, callId)
  }

  /**
   * Up to Android 9, also opens the app's call screen directly. The
   * full-screen notification should do it, but some phones (EMUI 9) show it
   * only as an ordinary notification, leaving the call to be found after
   * unlocking. Android 9 still lets an app open a screen from the background;
   * from Android 10 it does not, and there the full-screen notification works
   * as designed.
   */
  private fun openCallScreen(context: Context, callId: String) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) return
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
    intent.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
    intent.putExtra(EXTRA_CALL_ID, callId)
    intent.putExtra(EXTRA_ACTION, ACTION_OPEN)
    try {
      context.startActivity(intent)
      CallDebugLog.add(context, "startActivity ok")
    } catch (error: Exception) {
      // The notification is still there.
      CallDebugLog.add(context, "startActivity failed ${error.javaClass.simpleName}")
    }
  }

  /**
   * Turns the screen on for a few seconds. Android is meant to do this for a
   * full-screen call notification, but some phones (EMUI 9 on a Huawei P20
   * Lite, 2026-11-29) only show it if the screen is already on: the phone
   * rang in the dark and the call screen appeared only after unlocking. Once
   * the screen is on, the full-screen call shows over the lock screen.
   */
  @Suppress("DEPRECATION")
  private fun wakeScreen(context: Context) {
    val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    if (power.isInteractive) return
    power.newWakeLock(
      PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE,
      "seixo:call-ring",
    ).acquire(10_000L)
  }

  fun cancel(context: Context, callId: String) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.cancel(notificationId(callId))
  }

  private fun ensureChannel(context: Context, manager: NotificationManager) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    val channel = NotificationChannel(CHANNEL_ID, texts().channel, NotificationManager.IMPORTANCE_HIGH).apply {
      setSound(
        RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build(),
      )
      enableVibration(true)
      vibrationPattern = VIBRATION
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    manager.createNotificationChannel(channel)
  }

  /** Opens Seixo, saying which call and what was pressed. */
  private fun appIntent(context: Context, callId: String, action: String): PendingIntent {
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName)!!.apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
      putExtra(EXTRA_CALL_ID, callId)
      putExtra(EXTRA_ACTION, action)
    }
    return PendingIntent.getActivity(
      context,
      // Distinct per call and action, or Android would reuse one for both.
      (callId + action).hashCode(),
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private fun declineIntent(context: Context, callId: String): PendingIntent {
    val intent = Intent(context, CallActionReceiver::class.java).apply {
      putExtra(EXTRA_CALL_ID, callId)
      putExtra(EXTRA_ACTION, ACTION_DECLINE)
    }
    return PendingIntent.getBroadcast(
      context,
      (callId + ACTION_DECLINE).hashCode(),
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private val VIBRATION = longArrayOf(0, 800, 600, 800, 600)

  private data class Texts(val title: String, val body: String, val answer: String, val decline: String, val channel: String)

  /**
   * In the phone's language, from the app's three; the native side cannot
   * read the app's own translations. English for anything else, as the app.
   */
  private fun texts(): Texts = when (Locale.getDefault().language) {
    "pt" -> Texts("Chamada do Seixo", "Chamada cifrada a tocar", "Atender", "Recusar", "Chamadas")
    "es" -> Texts("Llamada de Seixo", "Llamada cifrada entrante", "Contestar", "Rechazar", "Llamadas")
    else -> Texts("Seixo call", "Encrypted call ringing", "Answer", "Decline", "Calls")
  }
}
