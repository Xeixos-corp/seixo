package expo.modules.calls

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * "Decline" on the ringing notification: stops it ringing, without opening
 * the app. The caller is not told (that would need the app to send an
 * encrypted message); they hear no answer, as from a phone that is off. If
 * Seixo is running, it is told too, so it stops its own ringing screen.
 */
class CallActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val callId = intent.getStringExtra(CallNotifications.EXTRA_CALL_ID) ?: return
    CallNotifications.cancel(context, callId)
    CallsExpoAndroidModule.deliver(callId, CallNotifications.ACTION_DECLINE)
  }
}
