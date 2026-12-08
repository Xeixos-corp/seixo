import * as Application from 'expo-application';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { isLocalOnlyConversationId } from '../store/conversationsStore';
import { requestSealedCallPush } from '../transport/delivery';
import { getPeerAccessKey } from '../transport/peerAccessKeys';
import { supabase } from '../transport/supabaseClient';

/**
 * Asks the server to wake the other phone with a VoIP push, so it rings even
 * when Seixo is closed there (supabase/functions/call-push).
 *
 * This is the one point where the server learns a call is being made: that
 * this account asked for the other member of this conversation to be rung,
 * at this moment. Not whether it was answered, not for how long, and nothing
 * of what was said. Without it, a call could only reach a phone with the app
 * already open. The push itself carries only the call's random id.
 */
export async function requestCallPush(
  channelId: string,
  peerUserId: string,
  callId: string,
  cancel = false,
): Promise<void> {
  // Seixo 2.0: with their access key, the sealed way, so the server learns
  // only that someone holding it asked to ring them (migration 0050). A
  // conversation that lives only on the phones has no other way; one with a
  // channel still has the old one, for a peer whose key this phone lacks.
  const accessKey = await getPeerAccessKey(peerUserId);
  if (accessKey) {
    await requestSealedCallPush(peerUserId, accessKey, callId, cancel);
    return;
  }
  if (isLocalOnlyConversationId(channelId)) throw new Error('no access key to ring this person with');
  const { error } = await supabase.functions.invoke('call-push', {
    // `cancel`: the call was given up before it was answered, so a phone
    // still ringing from a push (Android, Seixo closed) is told to stop.
    body: { channel_id: channelId, call_id: callId, ...(cancel ? { cancel: true } : null) },
  });
  if (error) throw error;
}

/**
 * Stores this phone's VoIP token, separate from the ordinary push token: it
 * is a different token, for a different kind of push, and it exists even
 * when notifications are turned off.
 *
 * Which app it belongs to travels with it: Seixo Dev has its own bundle id,
 * and a push sent under the other app's name simply fails.
 */
export async function upsertVoipToken(userId: string, token: string): Promise<void> {
  const bundleId = Application.applicationId ?? '';
  const { error } = await supabase.from('voip_tokens').upsert(
    {
      user_id: userId,
      token,
      // Android: the phone's Firebase (FCM) token, which call-push uses to
      // send a high-priority data message instead of an Apple VoIP push
      // (migration 0042). One Firebase project serves both Android apps.
      topic: Platform.OS === 'android' ? 'android' : `${bundleId}.voip`,
      // Production for both apps. Seixo Dev is installed as an ad hoc build,
      // and ad hoc builds talk to Apple's production push servers; sending its
      // token to the sandbox got "BadDeviceToken" (2026-11-22). The column
      // stays for a build ever signed for development.
      sandbox: false,
      // This app understands the "stopped ringing" push (1.22.0), stated
      // for this very token: if the same account later registers a token
      // from an older app, the two no longer match and the server does not
      // send it there, where it would ring as a new call (migration 0046).
      cancel_ok_for: Platform.OS === 'ios' && nativeUnderstandsCancel() ? token : null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  if (error) throw new Error(error.message);
}

/**
 * Android's counterpart of the VoIP token: the phone's Firebase registration
 * token, the address a call's high-priority message is sent to. Available
 * whether or not notifications are allowed, like Apple's VoIP token. Null on
 * iOS, or if Firebase cannot give one (no Google services on the phone).
 */
export async function androidCallToken(): Promise<string | null> {
  if (Platform.OS !== 'android') return null;
  try {
    const token = await Notifications.getDevicePushTokenAsync();
    return typeof token.data === 'string' ? token.data : null;
  } catch (error) {
    console.warn('[calls] no Firebase token for calls', error);
    return null;
  }
}

/**
 * Whether the installed app's native side handles the "stopped ringing" push:
 * from 1.22.0. Asked of the native build, not of the JavaScript, because a
 * development build fed new JavaScript over Metro still has its old native
 * code, which would ring again on that push.
 */
function nativeUnderstandsCancel(): boolean {
  const [major, minor] = (Application.nativeApplicationVersion ?? '0.0').split('.').map((n) => Number(n) || 0);
  return major > 1 || (major === 1 && minor >= 22);
}
