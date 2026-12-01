import * as Haptics from 'expo-haptics';

/**
 * Short taps felt in the finger, to confirm an action without looking:
 * starting and ending a voice recording above all (Bruno, 2026-12-01).
 * Kept to a few places on purpose: a tap everywhere would mean nothing.
 *
 * Never throws. A build made before expo-haptics was added has no native
 * side for it, and a missing tap must not break the action it confirms.
 */
function attempt(run: () => Promise<void>): void {
  try {
    run().catch(() => undefined);
  } catch {
    // No native module in this build.
  }
}

/** Something started: recording began. */
export function hapticStart(): void {
  attempt(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
}

/** Done and sent: a voice message left. */
export function hapticSuccess(): void {
  attempt(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
}

/** Something ended without result: a recording thrown away. */
export function hapticLight(): void {
  attempt(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
}

/** Attention: the recording reached its limit and is being sent by itself. */
export function hapticWarning(): void {
  attempt(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
}

/** A small choice made: a reaction, a copy. */
export function hapticSelection(): void {
  attempt(() => Haptics.selectionAsync());
}
