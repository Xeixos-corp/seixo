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
import { applyDecryptedMessage } from './ingest';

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
 * Group messages through the mailbox come with step 5 (their payload will
 * carry the group's id). Until then everything here is one to one.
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
 * The conversation a one-to-one message from `sender` belongs in: the one
 * already open with them (old or new), or a new one only on this phone.
 */
function conversationFor(sender: string): string {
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

  const channelId = conversationFor(sender);
  applyDecryptedMessage(
    channelId,
    sender,
    { id: row.id, createdAt: row.createdAt, expiresAt: row.expiresAt, ciphertext: '' },
    opened.plaintext,
    false,
  );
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
