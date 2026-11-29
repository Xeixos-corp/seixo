import { Platform } from 'react-native';

/**
 * Whether this phone can make and take calls.
 *
 * Android joined on 2026-11-29: a call works there while the app is open
 * (audio routing in modules/audio-session-expo/android). Ringing a closed app
 * on Android, the counterpart of iOS's PushKit and CallKit, is still to come:
 * until then the call shows only if the app is in front.
 */
export const CALLS_SUPPORTED = Platform.OS === 'ios' || Platform.OS === 'android';
