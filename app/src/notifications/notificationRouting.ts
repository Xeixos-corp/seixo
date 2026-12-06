import { useConversationsStore, type Conversation } from '../store/conversationsStore';
import { useMessagesStore } from '../store/messagesStore';
import { navigationRef } from '../navigation/navigationRef';
import { useAppLockStore } from '../store/appLockStore';

/**
 * Opens the right conversation when a notification is tapped.
 *
 * Note what is *not* happening here: the notification carries no channel id.
 * The obvious implementation would put one in the push payload, but that
 * payload passes through Expo's push service and Apple's, so both would learn
 * which conversation each device belongs to -- enough, across many
 * notifications, to reconstruct who talks to whom. That is precisely the
 * metadata the no-sender-column design and
 * supabase/migrations/0010_push_notifications.sql go out of their way not to
 * create, and it would be careless to hand it to a third party for the sake of
 * a convenience. The device already knows which conversation has a new
 * message, so it works this out locally instead.
 *
 * The catch is timing: a tap can arrive before the app has finished fetching,
 * so there may be no unread message to find yet. Rather than giving up (and
 * dumping the user on the list), the request stays open for a few seconds and
 * is retried whenever messages change or the navigator becomes available.
 */
let openUntil = 0;
/** When the tap happened: a locked app keeps the request for this long at most. */
let requestedAt = 0;
const WINDOW_MS = 8000;
const LOCKED_LIMIT_MS = 2 * 60 * 1000;

function newestUnread(): Conversation | null {
  const { conversations } = useConversationsStore.getState();
  const { messagesByChannel } = useMessagesStore.getState();

  let best: Conversation | null = null;
  let bestAt = 0;

  for (const conversation of conversations) {
    const since = conversation.lastReadAt ? Date.parse(conversation.lastReadAt) : 0;
    for (const message of messagesByChannel[conversation.channelId] ?? []) {
      if (message.isMine === true) continue;
      const at = Date.parse(message.createdAt);
      if (at > since && at > bestAt) {
        bestAt = at;
        best = conversation;
      }
    }
  }
  return best;
}

/** Retried from several places; safe to call at any time. */
export function tryOpenPendingConversation(): void {
  if (openUntil === 0) return;
  // Behind the app lock nothing can open yet, and Face ID or a typed code
  // can take longer than the window: the request waits for the unlock, and
  // its few seconds start counting from there (Bruno, 2026-12-06: a tapped
  // notification landed on the list when the app was locked).
  const lock = useAppLockStore.getState();
  if (lock.enabled && !lock.unlocked && Date.now() - requestedAt < LOCKED_LIMIT_MS) {
    openUntil = Date.now() + WINDOW_MS;
    return;
  }
  if (Date.now() > openUntil) return;
  if (!navigationRef.isReady()) return;
  // The navigator opens on the start screen, which checks the session and
  // then replaces itself with the list. Opening a conversation before that
  // lets the replacement take its place, so this waits for the list
  // (retried on every navigation change, RootNavigator's onStateChange).
  if (navigationRef.getCurrentRoute()?.name === 'Onboarding') return;

  const target = newestUnread();
  if (!target) return;

  openUntil = 0;
  navigationRef.navigate('Conversation', {
    channelId: target.channelId,
    peerUserId: target.peerUserId,
  });
}

export function requestOpenNewestUnread(windowMs = WINDOW_MS): void {
  requestedAt = Date.now();
  openUntil = Date.now() + windowMs;
  tryOpenPendingConversation();
}

// Messages arriving is the event most likely to make a pending request
// satisfiable, since the usual reason it cannot be satisfied yet is that the
// catch-up fetch has not returned.
useMessagesStore.subscribe(() => {
  tryOpenPendingConversation();
});
