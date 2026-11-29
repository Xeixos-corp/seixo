package expo.modules.calls

import android.content.Context

/**
 * Development aid: what the native side did with a call, kept on the phone
 * and read by the app when it next runs (it logs them to Metro in
 * development). The native side has no other way to report on a phone with
 * no USB connection. Holds times and steps only, never anything about who.
 */
object CallDebugLog {
  private const val PREFS = "seixo_call_debug"
  private const val KEY = "lines"

  fun add(context: Context, line: String) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val lines = (prefs.getString(KEY, "") ?: "").split('\n').filter { it.isNotEmpty() }.takeLast(40)
    val stamped = "${System.currentTimeMillis() % 100000} $line"
    prefs.edit().putString(KEY, (lines + stamped).joinToString("\n")).apply()
  }

  fun drain(context: Context): List<String> {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val lines = (prefs.getString(KEY, "") ?: "").split('\n').filter { it.isNotEmpty() }
    prefs.edit().remove(KEY).apply()
    return lines
  }
}
