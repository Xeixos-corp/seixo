package expo.modules.calls

import android.media.AudioAttributes
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.view.WindowManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * What the JavaScript side needs from Android's ringing call
 * (src/calls/callManager.ts): which call opened the app and whether Answer
 * was pressed, and a way to stop the ringing notification once the app has
 * taken over.
 *
 * Named CallsExpoAndroid, not CallsExpo, on purpose: the JavaScript treats
 * the presence of CallsExpo as "this phone has CallKit", which Android does
 * not.
 */
class CallsExpoAndroidModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CallsExpoAndroid")
    Events("onCallAction")

    OnCreate { instance = this@CallsExpoAndroidModule }
    OnDestroy { if (instance === this@CallsExpoAndroidModule) instance = null }

    /** The call action that opened or resumed the app and has not been read yet. */
    Function("consumeCallAction") {
      val action = pending
      pending = null
      action?.let { mapOf("callId" to it.first, "action" to it.second) }
    }

    /** Development: what the native side did with recent calls. */
    Function("drainDebugLog") {
      val context = appContext.reactContext ?: return@Function emptyList<String>()
      CallDebugLog.drain(context)
    }

    AsyncFunction("cancelCallNotification") { callId: String ->
      val context = appContext.reactContext ?: return@AsyncFunction Unit
      CallNotifications.cancel(context, callId)
      Unit
    }

    // The phone's own ringtone, for a call ringing in the app. Until now an
    // Android phone with Seixo open only vibrated. Looped until stopped.
    AsyncFunction("startRingtone") {
      val context = appContext.reactContext ?: return@AsyncFunction Unit
      ringtone?.stop()
      ringtone = RingtoneManager.getRingtone(context, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE))?.apply {
        audioAttributes = AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) isLooping = true
        play()
      }
      Unit
    }

    AsyncFunction("stopRingtone") {
      ringtone?.stop()
      ringtone = null
      Unit
    }

    // Called once the call screen is showing: only then may the app come
    // over the lock screen, so nothing else of it is ever seen there.
    // Kept for the JavaScript side's call when the call screen is up: the
    // app is already over the lock screen (LockScreenCall, from the opening),
    // so there is nothing more to do here.
    AsyncFunction("showOverLockScreen") {
      Unit
    }

    // Called when the call is over. Showing over the lock screen is for the
    // call only: left on, all of Seixo would open on a locked phone.
    AsyncFunction("leaveLockScreen") {
      val activity = Companion.activity?.get() ?: appContext.currentActivity ?: return@AsyncFunction Unit
      activity.runOnUiThread { LockScreenCall.hide(activity) }
      Unit
    }
  }

  companion object {
    /** The app's activity, kept by CallActivityListener. */
    @Volatile var activity: java.lang.ref.WeakReference<android.app.Activity>? = null
    @Volatile private var ringtone: Ringtone? = null
    @Volatile private var instance: CallsExpoAndroidModule? = null
    @Volatile private var pending: Pair<String, String>? = null

    /**
     * Hands an action to JavaScript: as an event if the app is running, and
     * kept for consumeCallAction in case it is still starting (a cold start
     * from the notification, before any listener exists).
     */
    fun deliver(callId: String, action: String) {
      pending = callId to action
      instance?.sendEvent("onCallAction", mapOf("callId" to callId, "action" to action))
    }
  }
}
