import { requireOptionalNativeModule } from 'expo-modules-core';

type HapticsModule = typeof import('expo-haptics');

// Loaded only if this build has the native side: expo-haptics looks its
// native module up as soon as it is imported, and on a build made before it
// was added that would throw and take the conversation screen down with it.
let haptics: HapticsModule | null | undefined;
function load(): HapticsModule | null {
  if (haptics !== undefined) return haptics;
  haptics = requireOptionalNativeModule('ExpoHaptics') ? (require('expo-haptics') as HapticsModule) : null;
  return haptics;
}

/**
 * Short taps felt in the finger, to confirm an action without looking:
 * starting and ending a voice recording above all (Bruno, 2026-12-01).
 * Kept to a few places on purpose: a tap everywhere would mean nothing.
 *
 * Never throws. A build made before expo-haptics was added has no native
 * side for it, and a missing tap must not break the action it confirms.
 */
function attempt(run: (h: HapticsModule) => Promise<void>): void {
  try {
    const h = load();
    if (h) run(h).catch(() => undefined);
  } catch {
    // No native module in this build.
  }
}

/** Something started: recording began. */
export function hapticStart(): void {
  attempt((h) => h.impactAsync(h.ImpactFeedbackStyle.Medium));
}

/** Done and sent: a voice message left. */
export function hapticSuccess(): void {
  attempt((h) => h.notificationAsync(h.NotificationFeedbackType.Success));
}

/** Something ended without result: a recording thrown away. */
export function hapticLight(): void {
  attempt((h) => h.impactAsync(h.ImpactFeedbackStyle.Light));
}

/** Attention: the recording reached its limit and is being sent by itself. */
export function hapticWarning(): void {
  attempt((h) => h.notificationAsync(h.NotificationFeedbackType.Warning));
}

/** A small choice made: a reaction, a copy. */
export function hapticSelection(): void {
  attempt((h) => h.selectionAsync());
}
