package expo.modules.calls

import android.app.Activity
import android.graphics.Color
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager

/**
 * The app over the lock screen, for a call only.
 *
 * `show` lets the activity appear over the lock screen and turn the screen
 * on, and lays a plain dark view over everything the app draws, so that
 * nothing of Seixo (the conversation list while it starts up) is visible on
 * a locked phone. The call screen is a separate window above it. `hide`
 * removes both when the call is over.
 */
object LockScreenCall {
  private const val COVER_TAG = "seixo-lock-screen-cover"

  fun show(activity: Activity) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      activity.setShowWhenLocked(true)
      activity.setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      activity.window.addFlags(
        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON,
      )
    }
    val root = activity.window.decorView as ViewGroup
    if (root.findViewWithTag<View>(COVER_TAG) != null) return
    val cover = View(activity).apply {
      tag = COVER_TAG
      setBackgroundColor(Color.BLACK)
      isClickable = true // takes the touches, so nothing under it can be pressed
      elevation = 1000f
    }
    root.addView(cover, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
  }

  fun hide(activity: Activity) {
    (activity.window.decorView as ViewGroup).findViewWithTag<View>(COVER_TAG)?.let {
      (it.parent as? ViewGroup)?.removeView(it)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      activity.setShowWhenLocked(false)
      activity.setTurnScreenOn(false)
    } else {
      @Suppress("DEPRECATION")
      activity.window.clearFlags(
        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON,
      )
    }
  }
}
