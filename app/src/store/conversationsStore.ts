import { create } from 'zustand';
import { visibleProfile } from './peerProfilesStore';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { supabase } from '../transport/supabaseClient';
import { CALLS_SUPPORTED } from '../calls/support';

// Default per-message disappearing timer (1 day) for newly started
// conversations — the schema requires expires_at on every row regardless
// (supabase/migrations/0001_init.sql), so there's always *some* TTL; this is
// just the starting point before the user picks one in ConversationScreen.
export const DEFAULT_TTL_SECONDS = 24 * 60 * 60;

export type Conversation = {
  channelId: string;
  peerUserId: string;
  /** Disappearing-message timer applied to messages sent in this conversation. */
  ttlSeconds: number;
  /**
   * Local-only label for this peer, chosen by this user. Never sent anywhere:
   * the server only ever knows the opaque user_id, and naming a contact is
   * not something it should learn. Undefined until the user sets one.
   */
  nickname?: string;
  /**
   * When this user last had the conversation open, as an ISO timestamp.
   * Anything received after it counts as unread. Kept per-conversation and
   * purely local -- "have I read this" is exactly the kind of thing the
   * server has no business knowing, and there are no read receipts.
   *
   * Undefined for conversations that predate this field, and for ones never
   * opened; both are treated as "everything received so far is unread".
   */
  lastReadAt?: string;
  /**
   * A group, rather than a one-to-one conversation. Absent on conversations
   * recorded before groups existed, which are all direct.
   */
  isGroup?: boolean;
  /** Everyone in the group, this device included. Empty for direct chats. */
  memberIds?: string[];
  /** Who may add and remove members. Only they see those controls. */
  ownerId?: string;
  /** The group's photo, chosen by its owner (1.22.0), as it arrived encrypted. */
  groupPhotoBase64?: string;
  /**
   * Notifications for this conversation are silenced.
   *
   * Unlike the nickname, this one is not local by choice: the server is what
   * sends the notification, and the push payload carries no channel id for
   * the phone to match against, so the phone cannot filter what it receives
   * (see supabase/migrations/0023_mute_conversations.sql). Kept here as well
   * so the list can show it immediately, and re-read from the server on every
   * launch, which is the copy that decides.
   */
  muted?: boolean;
  /**
   * Someone else started this conversation, or added this user to the group,
   * and it has not been opened yet.
   *
   * A conversation only counted as unread once a message arrived, so a
   * conversation started with nothing in it landed in the list looking
   * already read, with nothing to say anyone was waiting. It counts as one
   * unread item until opened. Local, like lastReadAt.
   */
  awaitingFirstOpen?: boolean;
  /**
   * Whether calls from this person may ring. False only for a one-to-one
   * conversation someone else started and in which this user has not written
   * yet: anyone with an ID can open a conversation, and a stranger should not
   * be able to ring a phone on the lock screen before being answered. Set to
   * true by this user's first message, or when this user started the
   * conversation, and never set back, so messages expiring changes nothing.
   * Their messages alone do not count: "hi" and a call straight after would
   * defeat it.
   *
   * Undefined on every conversation that predates this field, and on those
   * found on a phone's first reconcile (a new phone, a restored backup):
   * both count as true, so nobody's existing contacts stop ringing.
   * The server keeps the same fact (supabase/migrations/0040_accepts_calls.sql),
   * because a closed app is rung by a push it cannot refuse.
   */
  talked?: boolean;
  /**
   * Seixo 2.0: this conversation has carried messages through the mailbox,
   * so it no longer depends on a conversation on the server. The old one
   * goes quiet once both phones use their mailboxes, the server purges
   * conversations left empty (`purge-empty-stale-channels`), and the launch
   * reconcile drops what the server no longer lists: without this flag the
   * conversation would vanish from both phones. Reconcile leaves these alone.
   */
  local?: boolean;
};

/**
 * The id given to a one-to-one conversation that exists only on this phone,
 * started by a message that arrived through the mailbox. Keeps the field's
 * old name and meaning (a key for the conversation's messages) without
 * pretending a server channel exists.
 */
export function localDirectConversationId(peerUserId: string): string {
  return `dm-${peerUserId}`;
}

/** Whether a conversation id names nothing on the server (see above). */
export function isLocalOnlyConversationId(channelId: string): boolean {
  return channelId.startsWith('dm-');
}

/**
 * How many messages arrived from the peer since the user last opened this
 * conversation. Only counts messages this device did not send -- your own
 * message landing in the list should not make it look unread.
 */
export function unreadCount(
  conversation: Conversation,
  messages: { createdAt: string; isMine?: boolean; isControl?: boolean }[] | undefined,
): number {
  const fromPeer = countFromPeer(conversation, messages);
  // A new conversation with nothing in it yet still counts once, so it is
  // bold in the list and on the badge like anything else waiting to be read.
  return fromPeer === 0 && conversation.awaitingFirstOpen ? 1 : fromPeer;
}

function countFromPeer(
  conversation: Conversation,
  messages: { createdAt: string; isMine?: boolean; isControl?: boolean }[] | undefined,
): number {
  if (!messages?.length) return 0;
  const since = conversation.lastReadAt ? new Date(conversation.lastReadAt).getTime() : 0;
  return messages.filter(
    (message) =>
      message.isMine !== true &&
      // An edit or a reaction is not something new to read.
      message.isControl !== true &&
      new Date(message.createdAt).getTime() > since,
  ).length;
}

/**
 * What to show for a conversation in the UI. Falls back to a shortened
 * user_id, because the full one is a 36-character UUID that tells a human
 * nothing -- the list used to render it raw, which made two contacts
 * genuinely hard to tell apart.
 */
export function conversationDisplayName(
  conversation: Conversation,
  /**
   * What to call an unnamed group, already translated. Passed in because this
   * is a plain function with no access to i18n -- and the previous version,
   * which returned the member count on its own, displayed a group as the bare
   * number "3".
   */
  unnamedGroupLabel?: string,
): string {
  const nickname = conversation.nickname?.trim();
  if (nickname) return nickname;
  if (conversation.isGroup) {
    return unnamedGroupLabel ?? '—';
  }
  // The name they gave themselves (1.21.0), when they chose to show it here.
  const ownName = visibleProfile(conversation.peerUserId)?.name;
  if (ownName) return ownName;
  return `${conversation.peerUserId.slice(0, 8)}…`;
}

/**
 * The local name given to one person, found through whichever direct
 * conversation carries it.
 *
 * Nicknames are stored per conversation, which is right -- they belong to a
 * conversation with someone. But a person is the same person in a group, and
 * the members sheet listed them as raw 36-character ids, which made "block
 * this member" a decision taken blind. The name is already on the phone; it
 * only had to be looked up.
 *
 * Groups are skipped: their nickname is the group's own name, not a person's.
 */
export function peerNickname(conversations: Conversation[], peerUserId: string): string | undefined {
  return conversations.find((c) => !c.isGroup && c.peerUserId === peerUserId && c.nickname?.trim())
    ?.nickname?.trim();
}

type ConversationsState = {
  conversations: Conversation[];
  addConversation: (conversation: Conversation) => void;
  hasConversation: (channelId: string) => boolean;
  setConversationTtl: (channelId: string, ttlSeconds: number) => void;
  /**
   * Corrects a conversation this device recorded as the wrong kind.
   *
   * `addConversation` ignores a channel it already knows, which is right for
   * everything it carries locally (nickname, timer) -- but it also meant a
   * conversation once stored as direct when it is really a group stayed
   * wrong for ever, on every launch. Only the server knows the answer, so
   * the reconcile on startup applies it here.
   */
  setConversationKind: (
    channelId: string,
    kind: { isGroup: boolean; peerUserId: string; ownerId?: string },
  ) => void;
  setConversationNickname: (channelId: string, nickname: string) => void;
  setGroupPhoto: (channelId: string, photoBase64: string | undefined) => void;
  /** Records that this conversation has had a message, or was started here. */
  markTalked: (channelId: string) => void;
  /** Marks a conversation as carried by the mailbox (see `local`). */
  markLocal: (channelId: string) => void;
  /**
   * `newestMessageAt` lets this do nothing when there is nothing to mark --
   * see the implementation for why that matters more than it sounds.
   */
  markConversationRead: (channelId: string, newestMessageAt?: string) => void;
  /** Replaces a group's membership after the server confirms a change. */
  setGroupMembers: (channelId: string, memberIds: string[]) => void;
  setConversationMuted: (channelId: string, muted: boolean) => void;
  removeConversation: (channelId: string) => void;
  /**
   * Whether this device has already matched its list against the server once.
   * See registerIdentity.ts: the first time, every conversation it learns of
   * is old news (a fresh install, a restored backup), not something new.
   */
  hasReconciled?: boolean;
  setHasReconciled: () => void;
};

// Persisted: the list of known conversations (including the chosen TTL)
// doesn't depend on Double Ratchet state, unlike message content (see
// messagesStore.ts) — it's safe to keep across restarts even though the
// messages inside will stop being decryptable once the in-memory
// SignalDevice is gone.
export const useConversationsStore = create<ConversationsState>()(
  persist(
    (set, get) => ({
      conversations: [],
      addConversation: (conversation) => {
        if (get().conversations.some((c) => c.channelId === conversation.channelId)) {
          return;
        }
        set((state) => ({ conversations: [...state.conversations, conversation] }));
      },
      setConversationKind: (channelId, kind) => {
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c.channelId === channelId &&
            (c.isGroup !== kind.isGroup || c.peerUserId !== kind.peerUserId)
              ? {
                  ...c,
                  isGroup: kind.isGroup ? true : undefined,
                  peerUserId: kind.peerUserId,
                  ownerId: kind.isGroup ? (kind.ownerId ?? c.ownerId) : undefined,
                }
              : c,
          ),
        }));
      },
      hasConversation: (channelId) => get().conversations.some((c) => c.channelId === channelId),
      markTalked: (channelId) => {
        const conversation = get().conversations.find((c) => c.channelId === channelId);
        if (!conversation || conversation.isGroup) return;
        // Told to the server once per conversation; harmless to repeat, as
        // the server only ever moves it to true.
        // Never from a phone that cannot take calls: the server would push
        // calls to it that it cannot ring.
        // A conversation only on this phone has nothing on the server to
        // record it against, and needs nothing: it is rung with the access
        // key instead (calls/callPush.ts, migration 0050).
        if (conversation.talked !== true && CALLS_SUPPORTED && !isLocalOnlyConversationId(channelId)) {
          supabase.rpc('accept_calls', { channel: channelId }).then(({ error }) => {
            if (error) console.warn('[conversations] could not record accepts_calls', error.message);
          });
        }
        if (conversation.talked === true) return;
        set((state) => ({
          conversations: state.conversations.map((c) => (c.channelId === channelId ? { ...c, talked: true } : c)),
        }));
      },
      markLocal: (channelId) => {
        const conversation = get().conversations.find((c) => c.channelId === channelId);
        if (!conversation || conversation.local) return;
        set((state) => ({
          conversations: state.conversations.map((c) => (c.channelId === channelId ? { ...c, local: true } : c)),
        }));
      },
      setConversationTtl: (channelId, ttlSeconds) => {
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c.channelId === channelId ? { ...c, ttlSeconds } : c,
          ),
        }));
      },
      // Local-only rename. Trimming to empty clears it, so the display falls
      // back to the shortened user_id rather than showing a blank row.
      setConversationNickname: (channelId, nickname) => {
        const trimmed = nickname.trim();
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c.channelId === channelId ? { ...c, nickname: trimmed || undefined } : c,
          ),
        }));
      },
      setGroupPhoto: (channelId, photoBase64) => {
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c.channelId === channelId ? { ...c, groupPhotoBase64: photoBase64 } : c,
          ),
        }));
      },
      setGroupMembers: (channelId, memberIds) => {
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c.channelId === channelId ? { ...c, memberIds } : c,
          ),
        }));
      },
      // Only the local reflection of it. The server call belongs to whoever
      // toggles it, so that a failure there can be reported and this not
      // left claiming a conversation is silent when it isn't.
      setConversationMuted: (channelId, muted) => {
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c.channelId === channelId ? { ...c, muted } : c,
          ),
        }));
      },
      // Called when the conversation is opened, and again as messages arrive
      // while it is open (ConversationScreen) -- so a conversation the user is
      // actually looking at never accumulates an unread badge.
      //
      // The early return is not an optimisation, it is a bug fix. This used to
      // write a fresh timestamp every time it was called, including the dozens
      // of times a catch-up burst calls it -- one per message ingested. Each
      // write replaced the conversations array and re-rendered everything
      // subscribed to it, and because the call comes from an effect, React
      // counts each one as an update scheduled *during* a commit. Past fifty
      // of those in a chain React gives up and throws "Maximum update depth
      // exceeded", which is what people saw when they opened a notification
      // with a pile of messages waiting. Writing only when the read mark
      // actually moves ends the chain at one.
      markConversationRead: (channelId, newestMessageAt) => {
        const conversation = get().conversations.find((c) => c.channelId === channelId);
        if (!conversation) return;
        if (
          !conversation.awaitingFirstOpen &&
          newestMessageAt &&
          conversation.lastReadAt &&
          Date.parse(conversation.lastReadAt) >= Date.parse(newestMessageAt)
        ) {
          return;
        }
        const now = new Date().toISOString();
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c.channelId === channelId ? { ...c, lastReadAt: now, awaitingFirstOpen: undefined } : c,
          ),
        }));
      },
      // Used when blocking a peer (ConversationScreen.tsx) — hides the
      // conversation locally. Doesn't touch server-side channel/message
      // rows; those age out via the existing TTL purge like any other
      // conversation (see supabase/migrations/0007_blocking.sql).
      setHasReconciled: () => {
        if (!get().hasReconciled) set({ hasReconciled: true });
      },
      removeConversation: (channelId) => {
        set((state) => ({
          conversations: state.conversations.filter((c) => c.channelId !== channelId),
        }));
      },
    }),
    {
      name: 'conversations-store',
      storage: createJSONStorage(() => AsyncStorage),
    },
  ),
);

const ACCEPT_BACKFILL_KEY = 'calls.androidAcceptBackfill.v1';

/**
 * Android, once: tells the server this phone accepts calls in every one-to-one
 * conversation it has already talked in. Before Android could take calls
 * (2026-11-29), markTalked skipped that there, and it never repeats for a
 * conversation already marked as talked, so without this an Android phone
 * would only ever be rung in conversations started after the update.
 */
export async function backfillAcceptCalls(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    if ((await AsyncStorage.getItem(ACCEPT_BACKFILL_KEY)) === 'done') return;
    const talked = useConversationsStore
      .getState()
      .conversations.filter((c) => !c.isGroup && c.talked === true);
    for (const conversation of talked) {
      const { error } = await supabase.rpc('accept_calls', { channel: conversation.channelId });
      if (error) throw new Error(error.message);
    }
    await AsyncStorage.setItem(ACCEPT_BACKFILL_KEY, 'done');
  } catch (error) {
    // Tried again at the next start.
    console.warn('[conversations] could not backfill accepts_calls', error);
  }
}
