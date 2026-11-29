package expo.modules.calls

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

// In a file of its own, named *Package.kt: Expo's autolinking finds packages
// by that file name, and missed it inside CallsExpoAndroidModule.kt.
/** Registers the activity listener below. */
class CallsExpoPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context?): List<ReactActivityLifecycleListener> =
    listOf(CallActivityListener())
}

/**
 * Notices when the app is opened from the ringing notification: tells the
 * JavaScript side, and lets the app show over the lock screen at once (the
 * only moment Android allows it; set later, on an activity started behind the
 * lock screen, it is ignored), under a plain native cover. The call screen,
 * a window of its own, shows above the cover; the conversations stay hidden
 * under it until the call is over (CallsExpoAndroid.leaveLockScreen).
 */
class CallActivityListener : ReactActivityLifecycleListener {
  override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
    CallsExpoAndroidModule.activity = java.lang.ref.WeakReference(activity)
    handle(activity, activity.intent)
  }

  override fun onResume(activity: Activity) {
    CallsExpoAndroidModule.activity = java.lang.ref.WeakReference(activity)
  }

  override fun onNewIntent(intent: Intent): Boolean {
    handle(CallsExpoAndroidModule.activity?.get(), intent)
    return false
  }

  private fun handle(activity: Activity?, intent: Intent?) {
    val callId = intent?.getStringExtra(CallNotifications.EXTRA_CALL_ID) ?: return
    activity?.let { CallDebugLog.add(it, "activity got call, cold=${intent === it.intent}") }
    val action = intent.getStringExtra(CallNotifications.EXTRA_ACTION) ?: CallNotifications.ACTION_OPEN
    // Read once: a later recreation of the activity must not ring again.
    intent.removeExtra(CallNotifications.EXTRA_CALL_ID)
    activity?.let { LockScreenCall.show(it) }
    CallsExpoAndroidModule.deliver(callId, action)
  }
}
