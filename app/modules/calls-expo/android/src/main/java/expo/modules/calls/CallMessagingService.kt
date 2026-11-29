package expo.modules.calls

import android.app.ActivityManager
import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService

/**
 * Receives every Firebase message for Seixo on Android.
 *
 * A call's message (data `c`, the call's random id, sent by the call-push
 * Edge Function) rings the phone. Anything else is an ordinary message
 * notification and goes to expo-notifications exactly as before: this class
 * is a subclass of its service, so the token handling and notifications it
 * does are unchanged.
 */
class CallMessagingService : ExpoFirebaseMessagingService() {
  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    val callId = remoteMessage.data["c"]
    if (callId == null || !CALL_ID.matches(callId)) {
      super.onMessageReceived(remoteMessage)
      return
    }
    // The caller gave up before anyone answered: stop ringing. Without this
    // a closed app had no way to know, the encrypted "end" being readable
    // only by the app itself, and the phone rang on until touched.
    if (remoteMessage.data["end"] == "1") {
      CallDebugLog.add(applicationContext, "fcm end")
      CallNotifications.cancel(applicationContext, callId)
      CallsExpoAndroidModule.deliver(callId, CallNotifications.ACTION_CANCELLED)
      return
    }
    // With Seixo in front the call is already ringing in the app, which got
    // the offer itself; a second ringing screen over it would only confuse.
    val foreground = appInForeground()
    CallDebugLog.add(applicationContext, "fcm call foreground=$foreground")
    if (foreground) return
    CallNotifications.show(applicationContext, callId)
  }

  private fun appInForeground(): Boolean {
    val info = ActivityManager.RunningAppProcessInfo()
    ActivityManager.getMyMemoryState(info)
    return info.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
  }

  companion object {
    /** The same shape the server checks: 32 hex characters. */
    private val CALL_ID = Regex("^[0-9a-f]{32}$")
  }
}
