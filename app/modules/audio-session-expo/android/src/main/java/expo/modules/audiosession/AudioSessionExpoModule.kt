package expo.modules.audiosession

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.PowerManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The Android side of the audio session module: what a voice call needs from
 * the system, since react-native-webrtc leaves routing to the app.
 *
 * - Communication mode, so the call's sound comes out of the earpiece (like a
 *   phone call) rather than the speaker, and the microphone gets the system's
 *   echo cancellation for calls.
 * - The speaker button.
 * - The proximity sensor: with the phone at the ear the screen goes off, so
 *   a cheek cannot press Mute or End. Only while on the earpiece; on the
 *   speaker the phone is held away and the screen is needed.
 *
 * The voice-message helpers (playback, recording, earpiece routing) do
 * nothing here yet: expo-audio plays voice messages as media, which Android
 * never sends to the earpiece. They exist so the JavaScript side can call the
 * same functions on both platforms.
 */
class AudioSessionExpoModule : Module() {
  private var focusRequest: AudioFocusRequest? = null
  private var proximityLock: PowerManager.WakeLock? = null
  private var inCall = false

  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "No React context" }

  private val audioManager: AudioManager
    get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  override fun definition() = ModuleDefinition {
    Name("AudioSessionExpo")

    // Same events as iOS. Android does not move a call between speaker and
    // earpiece on its own the way iOS's call screen can, so neither is sent
    // yet; declared so addListener works.
    Events("onAudioInterruption", "onCallRouteChange")

    AsyncFunction("configureForPlayback") {}
    AsyncFunction("configureForRecording") {}
    AsyncFunction("startEarpieceRouting") {}
    AsyncFunction("stopEarpieceRouting") {}

    // `activate` is about CallKit on iOS; Android has no CallKit here, so the
    // session is always set up by this call.
    AsyncFunction("startCallAudio") { _: Boolean ->
      inCall = true
      requestFocus()
      audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
      setSpeaker(false)
    }

    AsyncFunction("stopCallAudio") {
      inCall = false
      releaseProximity()
      @Suppress("DEPRECATION")
      audioManager.isSpeakerphoneOn = false
      audioManager.mode = AudioManager.MODE_NORMAL
      abandonFocus()
    }

    AsyncFunction("setCallSpeaker") { on: Boolean ->
      setSpeaker(on)
    }

    OnDestroy {
      releaseProximity()
      abandonFocus()
    }
  }

  private fun setSpeaker(on: Boolean) {
    // setSpeakerphoneOn is deprecated from Android 12 in favour of
    // setCommunicationDevice, but still works there in communication mode,
    // and is the only way on the older phones this has to run on.
    @Suppress("DEPRECATION")
    audioManager.isSpeakerphoneOn = on
    if (on || !inCall) releaseProximity() else acquireProximity()
  }

  private fun acquireProximity() {
    val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    if (!power.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) return
    val lock = proximityLock
      ?: power.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "seixo:call-proximity")
        .also { proximityLock = it }
    if (!lock.isHeld) lock.acquire(4 * 60 * 60 * 1000L)
  }

  private fun releaseProximity() {
    proximityLock?.let { if (it.isHeld) it.release() }
  }

  private fun requestFocus() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
        )
        .build()
      focusRequest = request
      audioManager.requestAudioFocus(request)
    } else {
      @Suppress("DEPRECATION")
      audioManager.requestAudioFocus(null, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
    }
  }

  private fun abandonFocus() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
      focusRequest = null
    } else {
      @Suppress("DEPRECATION")
      audioManager.abandonAudioFocus(null)
    }
  }
}
