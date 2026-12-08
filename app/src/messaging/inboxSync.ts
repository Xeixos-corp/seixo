import { AppState } from 'react-native';
import type { NativeEventSubscription } from 'react-native';
import { isUntrustedIdentityError, openSealedMessage, sealedSenderAvailable } from '../crypto';
import { getSenderCertificate } from '../crypto/senderCertificate';
import {
  DEFAULT_TTL_SECONDS,
  localDirectConversationId,
  useConversationsStore,
} from '../store/conversationsStore';
import { useBlockedPeersStore } from '../store/blockedPeersStore';
import { useMessagesStore } from '../store/messagesStore';
import {
  deleteInboxRow,
  ensureMailbox,
  fetchInbox,
  subscribeToInbox,
  type InboxRow,
} from '../transport/mailbox';
import { fetchChannelKind, fetchChannelMembers } from '../transport/channels';
import { applyDecryptedMessage } from './ingest';
import { tellIfMuted } from './controlMessages';
import { readMailboxFields } from './payload';

/**
 * Receives through this account's mailbox (Seixo 2.0, docs/seixo-2.0.md,
 * step 4), beside the old per-conversation path in useMessageSync, which
 * keeps running for contacts still on an old app.
 *
 * Every row is a sealed envelope: the sender is learned only by opening it.
 * Both doors use that format; "identified" (row.sealed = false) only means
 * the sender logged in to deliver, because it had no access key yet. That
 * is deliberate: an identified envelope with a sender field the recipient
 * had to believe would let anyone's first message claim to be anyone. The
 * certificate inside proves it instead.
 *
 * A group copy says which group inside the encryption (payload `c`), and
 * is accepted only from someone this phone knows to be in that group.
 */

/** Rows handled this session, so a fetch racing the realtime event cannot open one twice. */
const handled = new Set<string>();

let unsubscribe: (() => void) | null = null;
let foreground: NativeEventSubscription | null = null;
let syncingFor: string | null = null;
let lastResync = 0;
/** One row at a time, in arrival order: the ratchet depends on it. */
let queue: Promise<void> = Promise.resolve();

function alreadyStored(messageId: string): boolean {
  const byChannel = useMessagesStore.getState().messagesByChannel;
  return Object.values(byChannel).some((messages) => messages.some((m) => m.id === messageId));
}

/**
 * Waits for the first reconcile with the server on this phone (at most 20
 * s). Until then an old conversation with the sender may exist on the server
 * without being in the list yet, after a restore for instance, and making a
 * new one here would leave two conversations with the same person.
 */
function firstReconcile(): Promise<void> {
  if (useConversationsStore.getState().hasReconciled) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, 20_000);
    const stop = useConversationsStore.subscribe((state) => {
      if (state.hasReconciled) done();
    });
    function done() {
      clearTimeout(timer);
      stop();
      resolve();
    }
  });
}

/**
 * The conversation a one-to-one message from `sender` belongs in: the one
 * already open with them (old or new), or a new one only on this phone.
 */
async function conversationFor(sender: string): Promise<string> {
  await firstReconcile();
  const store = useConversationsStore.getState();
  const existing = store.conversations.find((c) => !c.isGroup && c.peerUserId === sender);
  if (existing) {
    store.markLocal(existing.channelId);
    return existing.channelId;
  }
  const channelId = localDirectConversationId(sender);
  store.addConversation({
    channelId,
    peerUserId: sender,
    ttlSeconds: DEFAULT_TTL_SECONDS,
    // Someone else started it: waiting to be opened, and their calls do not
    // ring until this user has written back (conversationsStore, `talked`).
    awaitingFirstOpen: true,
    talked: false,
    local: true,
  });
  return channelId;
}

/**
 * Whether a group copy from `sender` belongs in group `groupId` on this
 * phone. The sealed certificate proves who sent it; this proves they are in
 * the group, so a contact holding this account's key cannot post into a
 * group they are not in.
 *
 * The member list on the phone is trusted when it already names the sender.
 * Otherwise the server is asked (membership lives there until release B):
 * someone added a moment ago, or a group this phone has not listed yet,
 * which is then added the way a new membership is (registerIdentity.ts).
 */
async function groupAccepts(groupId: string, sender: string, selfUserId: string): Promise<boolean> {
  await firstReconcile();
  const store = useConversationsStore.getState();
  const known = store.conversations.find((c) => c.channelId === groupId);
  if (known && !known.isGroup) return false;
  if (known?.memberIds?.includes(sender)) return true;

  let members: string[];
  try {
    // Only a member can read the list; anyone else gets an empty one.
    members = await fetchChannelMembers(groupId);
  } catch (error) {
    console.warn('[inbox] could not check group membership', error);
    throw error;
  }
  if (!members.includes(selfUserId) || !members.includes(sender)) return false;

  if (known) {
    store.setGroupMembers(groupId, members);
    return true;
  }
  const channel = await fetchChannelKind(groupId);
  if (channel?.kind !== 'group') return false;
  store.addConversation({
    channelId: groupId,
    peerUserId: '',
    ttlSeconds: DEFAULT_TTL_SECONDS,
    isGroup: true,
    memberIds: members,
    ownerId: channel.ownerId ?? undefined,
    awaitingFirstOpen: true,
  });
  return true;
}

async function discard(row: InboxRow, why: string): Promise<void> {
  await deleteInboxRow(row.id).catch((error) => console.warn('[inbox] could not delete', why, error));
}

async function take(row: InboxRow, selfUserId: string): Promise<void> {
  if (handled.has(row.id)) return;
  handled.add(row.id);

  if (Date.parse(row.expiresAt) <= Date.now()) return discard(row, 'expired');
  // Stored on an earlier run that ended before the delete went through.
  if (alreadyStored(row.id)) return discard(row, 'already stored');

  let opened;
  try {
    opened = openSealedMessage(row.envelope, Date.parse(row.createdAt));
  } catch (error) {
    if (isUntrustedIdentityError(error)) {
      // Their key changed. Left on the server rather than deleted: once this
      // user accepts the new key it may open on the next launch, and it
      // expires on its own timer if not.
      console.warn('[inbox] sender identity changed; kept for later', row.id);
      return;
    }
    // Not for us, a forged or expired certificate, a broken envelope: no
    // retry will open it.
    console.error('[inbox] could not open sealed message', row.id, error);
    return discard(row, 'unopenable');
  }

  const sender = opened.senderUserId;
  // The server cannot filter blocked senders any more (it does not know who
  // they are, D5), so the phone does: dropped unread.
  if (sender === selfUserId || useBlockedPeersStore.getState().isBlocked(sender)) {
    return discard(row, 'self or blocked');
  }

  const { groupId, sharedMessageId } = readMailboxFields(opened.plaintext);
  if (groupId) {
    // If the server cannot be asked, the copy is dropped: it is already
    // opened and the ratchet has moved past it, so leaving the row for a
    // retry would only fail to open it again. Showing it unchecked would let
    // a non-member post into the group. Rare, and only for a sender the
    // phone's own list does not already name.
    let accepted = false;
    try {
      accepted = await groupAccepts(groupId, sender, selfUserId);
    } catch {
      return discard(row, 'group check failed');
    }
    if (!accepted) return discard(row, 'not from a member of that group');
    applyDecryptedMessage(
      groupId,
      sender,
      // Every member's copy has its own row; the id they all share is the
      // sender's, so replies and reactions point at the same message.
      { id: sharedMessageId ?? row.id, createdAt: row.createdAt, expiresAt: row.expiresAt, ciphertext: '' },
      opened.plaintext,
      true,
    );
    void tellIfMuted(groupId, sender).catch((error) => console.warn('[inbox] could not pass on muting', error));
    return discard(row, 'delivered');
  }

  const channelId = await conversationFor(sender);
  applyDecryptedMessage(
    channelId,
    sender,
    { id: row.id, createdAt: row.createdAt, expiresAt: row.expiresAt, ciphertext: '' },
    opened.plaintext,
    false,
  );
  void tellIfMuted(channelId, sender).catch((error) => console.warn('[inbox] could not pass on muting', error));
  await discard(row, 'delivered');
}

function enqueue(row: InboxRow, selfUserId: string): void {
  queue = queue
    .then(() => take(row, selfUserId))
    .catch((error) => console.error('[inbox] failed to take row', row.id, error));
}

function connect(userId: string): void {
  unsubscribe?.();
  let disposed = false;
  const stop = subscribeToInbox(
    userId,
    (row) => enqueue(row, userId),
    () => {
      if (!disposed) resync(userId, 'subscription unhealthy');
    },
  );
  unsubscribe = () => {
    disposed = true;
    stop();
  };
  // Subscribe first, then catch up, so nothing lands in the gap between.
  fetchInbox()
    .then((rows) => rows.forEach((row) => enqueue(row, userId)))
    .catch((error) => console.error('[inbox] catch-up fetch failed', error));
}

function resync(userId: string, reason: string): void {
  const now = Date.now();
  if (now - lastResync < 5000) return;
  lastResync = now;
  console.log('[inbox] resyncing:', reason);
  connect(userId);
}

/**
 * Starts receiving through the mailbox. Called once registration has
 * finished (identity/registerIdentity.ts). Does nothing on a build without
 * sealed sender, so such a build never creates a mailbox it cannot read.
 */
export function startInboxSync(userId: string): void {
  if (!sealedSenderAvailable()) return;
  if (syncingFor === userId) return;
  stopInboxSync();
  syncingFor = userId;

  ensureMailbox(userId)
    .then(() => {
      if (syncingFor !== userId) return;
      connect(userId);
      foreground = AppState.addEventListener('change', (state) => {
        if (state === 'active') resync(userId, 'app returned to foreground');
      });
    })
    .catch((error) => {
      // Without a mailbox nobody can send to it, so nothing is lost: peers
      // keep using the old conversation. Tried again on the next launch.
      syncingFor = null;
      console.error('[inbox] could not set up the mailbox', error);
    });

  // Fetched early so the first sealed message this phone sends (step 5)
  // does not wait on it. Failure is harmless here.
  getSenderCertificate(userId).catch((error) => console.warn('[inbox] no sender certificate yet', error));
}

/** Account deleted or wiped. */
export function stopInboxSync(): void {
  unsubscribe?.();
  unsubscribe = null;
  foreground?.remove();
  foreground = null;
  syncingFor = null;
  handled.clear();
}
