import { requireOptionalNativeModule } from 'expo-modules-core';

type Subscription = { remove(): void };

type CallsModule = {
  getVoipToken(): string | null;
  reportIncomingCall(callId: string, name: string | null): Promise<boolean>;
  startOutgoingCall(callId: string, name: string | null): Promise<boolean>;
  reportOutgoingConnected(callId: string): Promise<void>;
  endCall(callId: string, reason: string): Promise<void>;
  setMuted(callId: string, muted: boolean): Promise<void>;
  addListener(event: string, listener: (body: Record<string, unknown>) => void): Subscription;
};

/**
 * Optional, like the other local modules: a build made before calls existed
 * has no native side, and the app must still run there -- calls then work
 * only while the app is open, with the app's own screen.
 */
const native = requireOptionalNativeModule<CallsModule>('CallsExpo');

/** Whether this build has CallKit and VoIP pushes. */
export const hasCallKit = native !== null;

export function getVoipToken(): string | null {
  try {
    return native?.getVoipToken() || null;
  } catch {
    return null;
  }
}

async function attempt<T>(label: string, fallback: T, run: (() => Promise<T>) | undefined): Promise<T> {
  if (!run) return fallback;
  try {
    return await run();
  } catch (error) {
    console.warn(`[callsExpo] ${label} failed`, error);
    return fallback;
  }
}

/** Shows (or renames) an incoming call on the iPhone's own call screen. */
export function reportIncomingCall(callId: string, name: string | null): Promise<boolean> {
  return attempt('reportIncomingCall', false, native ? () => native.reportIncomingCall(callId, name) : undefined);
}

export function startOutgoingCall(callId: string, name: string | null): Promise<boolean> {
  return attempt('startOutgoingCall', false, native ? () => native.startOutgoingCall(callId, name) : undefined);
}

export function reportOutgoingConnected(callId: string): Promise<void> {
  return attempt('reportOutgoingConnected', undefined, native ? () => native.reportOutgoingConnected(callId) : undefined);
}

/** `local` when this phone hung up; otherwise remote, unanswered, declined or failed. */
export function endCall(callId: string, reason: 'local' | 'remote' | 'unanswered' | 'declined' | 'failed'): Promise<void> {
  return attempt('endCall', undefined, native ? () => native.endCall(callId, reason) : undefined);
}

export function setCallMuted(callId: string, muted: boolean): Promise<void> {
  return attempt('setMuted', undefined, native ? () => native.setMuted(callId, muted) : undefined);
}

export type CallKitEvent =
  | { type: 'voipToken'; token: string }
  | { type: 'incoming'; callId: string }
  | { type: 'answer'; callId: string }
  | { type: 'end'; callId: string }
  /** The caller gave up and the server's "stopped" push ended the ringing (1.22.0). */
  | { type: 'remoteEnd'; callId: string }
  | { type: 'mute'; callId: string; muted: boolean }
  | { type: 'reset' }
  | { type: 'audioActivated' }
  | { type: 'audioDeactivated' };

/** Listens to everything CallKit and PushKit report. Returns an unsubscribe function. */
export function onCallKitEvent(listener: (event: CallKitEvent) => void): () => void {
  if (!native) return () => {};
  const map: [string, (body: Record<string, unknown>) => CallKitEvent][] = [
    ['onVoipToken', (b) => ({ type: 'voipToken', token: String(b.token ?? '') })],
    ['onIncomingCall', (b) => ({ type: 'incoming', callId: String(b.callId ?? '') })],
    ['onAnswer', (b) => ({ type: 'answer', callId: String(b.callId ?? '') })],
    ['onEnd', (b) => ({ type: 'end', callId: String(b.callId ?? '') })],
    ['onRemoteEnd', (b) => ({ type: 'remoteEnd', callId: String(b.callId ?? '') })],
    ['onMute', (b) => ({ type: 'mute', callId: String(b.callId ?? ''), muted: b.muted === true })],
    ['onReset', () => ({ type: 'reset' })],
    ['onAudioActivated', () => ({ type: 'audioActivated' })],
    ['onAudioDeactivated', () => ({ type: 'audioDeactivated' })],
  ];
  const subscriptions = map.map(([name, convert]) => {
    try {
      return native.addListener(name, (body) => listener(convert(body ?? {})));
    } catch (error) {
      console.warn('[callsExpo] could not listen for', name, error);
      return { remove() {} };
    }
  });
  return () => subscriptions.forEach((s) => s.remove());
}

/*
 * Android's ringing call (android/.../CallsExpoAndroidModule.kt): Android has
 * no CallKit, so the native side only rings while the app is closed and
 * tells the app which call opened it and whether Answer was pressed. The rest
 * is the app's own screen, as on iOS without CallKit.
 */
type AndroidCallsModule = {
  consumeCallAction(): { callId: string; action: string } | null;
  cancelCallNotification(callId: string): Promise<void>;
  leaveLockScreen(): Promise<void>;
  showOverLockScreen(): Promise<void>;
  startRingtone(): Promise<void>;
  stopRingtone(): Promise<void>;
  drainDebugLog(): string[];
  addListener(event: 'onCallAction', listener: (body: { callId?: string; action?: string }) => void): Subscription;
};

const androidNative = requireOptionalNativeModule<AndroidCallsModule>('CallsExpoAndroid');

export type AndroidCallAction = { callId: string; action: 'answer' | 'open' | 'decline' };

function toAction(body: { callId?: unknown; action?: unknown } | null | undefined): AndroidCallAction | null {
  const callId = typeof body?.callId === 'string' ? body.callId : '';
  const action = body?.action;
  if (!callId || (action !== 'answer' && action !== 'open' && action !== 'decline')) return null;
  return { callId, action };
}

/**
 * Listens for Answer, Decline and "opened from the ringing call". An action
 * that happened before this was called (the app was started by it) is
 * delivered at once.
 */
export function onAndroidCallAction(listener: (action: AndroidCallAction) => void): () => void {
  if (!androidNative) return () => {};
  let subscription: Subscription = { remove() {} };
  try {
    subscription = androidNative.addListener('onCallAction', (body) => {
      // Read and cleared, so the same press is not handled twice.
      androidNative.consumeCallAction();
      const action = toAction(body);
      if (action) listener(action);
    });
    const waiting = toAction(androidNative.consumeCallAction());
    if (waiting) listener(waiting);
  } catch (error) {
    console.warn('[callsExpo] could not listen for Android call actions', error);
  }
  return () => subscription.remove();
}

export function cancelAndroidCallNotification(callId: string): Promise<void> {
  return attempt('cancelCallNotification', undefined, androidNative ? () => androidNative.cancelCallNotification(callId) : undefined);
}

export function leaveAndroidLockScreen(): Promise<void> {
  return attempt('leaveLockScreen', undefined, androidNative ? () => androidNative.leaveLockScreen() : undefined);
}

/** Development: the native side's notes on recent calls, emptied as read. */
export function drainAndroidCallDebugLog(): string[] {
  try {
    return androidNative?.drainDebugLog() ?? [];
  } catch {
    return [];
  }
}

/** Lets the app show over the lock screen, once the call screen is up. */
export function showAndroidOverLockScreen(): Promise<void> {
  return attempt('showOverLockScreen', undefined, androidNative ? () => androidNative.showOverLockScreen() : undefined);
}

/** Android: the phone's ringtone for a call ringing in the app, and stopping it. */
export function startAndroidRingtone(): Promise<void> {
  return attempt('startRingtone', undefined, androidNative ? () => androidNative.startRingtone() : undefined);
}

export function stopAndroidRingtone(): Promise<void> {
  return attempt('stopRingtone', undefined, androidNative ? () => androidNative.stopRingtone() : undefined);
}
