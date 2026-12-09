import * as Crypto from 'expo-crypto';
import { sealMessage, sealedSenderAvailable } from '../crypto';
import { DEMO_ACCOUNT_ID } from '../config/support';
import { getSenderCertificate } from '../crypto/senderCertificate';
import { getCurrentUserId } from '../identity/currentUser';
import { useBlockedPeersStore } from '../store/blockedPeersStore';
import { isLocalOnlyConversationId, useConversationsStore } from '../store/conversationsStore';
import {
  BadAccessKeyError,
  deliverIdentified,
  deliverSealed,
  mailboxAcceptsSealed,
  noteChannelUsed,
  type Delivered,
} from '../transport/delivery';
import { getOwnAccessKey } from '../transport/mailbox';
import { DEFAULT_MESSAGE_TTL_SECONDS, sendMessage } from '../transport/messages';
import { forgetPeerAccessKey, getPeerAccessKey } from '../transport/peerAccessKeys';
import { encryptForPeer, REMOTE_DEVICE_ID, withSession } from './encryptForPeer';
import { withMailboxFields } from './payload';
import { quietMembersOf, wantsQuietDirect } from './quietRequests';

/**
 * Sends one already-encoded payload to one person or to a group's members
 * (Seixo 2.0, step 5, docs/seixo-2.0.md 10). The single place that decides,
 * per message, which way it goes:
 *
 * - **Their mailbox, sealed**, when they have one and this phone holds their
 *   access key. The server learns that someone wrote to them, not who.
 * - **Their mailbox, identified**, when they have one but this phone has no
 *   key for it yet (a first contact, or they made a new key). Logged in, so
 *   the server knows the sender, as it does today; their reply brings the
 *   key and from then on it is sealed.
 * - **The old conversation**, for someone still on a build without a
 *   mailbox, and as the fallback when this phone cannot seal (no
 *   certificate). Reaches them exactly as before.
 *
 * Whatever goes into a mailbox carries this account's own access key inside
 * the encryption, so every contact on 2.0 can answer sealed.
 *
 * Returns the message's id and times, like the old sendMessage, so callers
 * that record their own message keep working unchanged.
 */

export type SendOptions = {
  silent?: boolean;
  /** How long the server keeps it, when shorter than the device lifetime. */
  serverTtlSeconds?: number;
  /**
   * Must go the old way: its attachment was stored under the message's row
   * id, which only the old path produces (see attachmentsGoByMailbox).
   */
  oldPathOnly?: boolean;
};

export type Sent = { id: string; createdAt: string; expiresAt: string };

/** How long a "no mailbox" answer is trusted before asking again. */
const NO_MAILBOX_RECHECK_MS = 10 * 60 * 1000;

/** Peers known to have a mailbox (it does not go away), and when others were last checked. */
const hasMailbox = new Set<string>();
const checkedWithout = new Map<string, number>();

/**
 * Whether this person runs a build with a mailbox. Unknown (the question
 * failed) counts as no: the old conversation still reaches a phone on 2.0,
 * which reads both paths until release B.
 */
export async function peerHasMailbox(peerUserId: string): Promise<boolean> {
  // The demo account stays on the old path until release B (decided
  // 2026-12-08, docs/seixo-2.0.md section 11): App Review reaches it the way
  // it was approved, and its WebAssembly has no sealed sender yet. It has no
  // mailbox, so the server would answer no anyway; this keeps it that way
  // even if one were ever made by mistake, and spares the question.
  if (peerUserId === DEMO_ACCOUNT_ID) return false;
  if (hasMailbox.has(peerUserId)) return true;
  // Holding their key means they sent it, from a mailbox.
  if (await getPeerAccessKey(peerUserId)) {
    hasMailbox.add(peerUserId);
    return true;
  }
  const checkedAt = checkedWithout.get(peerUserId);
  if (checkedAt !== undefined && Date.now() - checkedAt < NO_MAILBOX_RECHECK_MS) return false;
  try {
    if (await mailboxAcceptsSealed(peerUserId)) {
      hasMailbox.add(peerUserId);
      return true;
    }
  } catch (error) {
    console.warn('[send] could not ask about a mailbox', error);
    return false;
  }
  checkedWithout.set(peerUserId, Date.now());
  return false;
}

/** Whether this phone can send through mailboxes at all right now. */
export function canSendSealed(): boolean {
  return sealedSenderAvailable() && !!getCurrentUserId();
}

/**
 * An old server channel that now only carries mailbox traffic gets no new
 * rows, and the hourly purge removes channels that never had one after a
 * week (migration 0026), taking a group's member list with it. Telling the
 * server once per launch that the channel is in use prevents that, and says
 * less than the message row it replaces did.
 */
const notedChannels = new Set<string>();
function keepChannel(channelId: string): void {
  if (isLocalOnlyConversationId(channelId) || notedChannels.has(channelId)) return;
  notedChannels.add(channelId);
  noteChannelUsed(channelId).catch((error) => {
    notedChannels.delete(channelId);
    console.warn('[send] could not mark the channel as used', error);
  });
}

/** Seals one copy for one person and puts it in their mailbox, by whichever door their key allows. */
async function sealAndDeliver(
  peerUserId: string,
  plaintext: string,
  certificate: string,
  expiresAt: string,
  silent: boolean,
): Promise<Delivered> {
  const envelope = await withSession(peerUserId, () =>
    sealMessage(peerUserId, REMOTE_DEVICE_ID, plaintext, certificate),
  );
  const peerKey = await getPeerAccessKey(peerUserId);
  if (peerKey) {
    try {
      return await deliverSealed(peerUserId, peerKey, envelope, expiresAt, silent);
    } catch (error) {
      if (!(error instanceof BadAccessKeyError)) throw error;
      // They made a new key. The same envelope goes through the other door:
      // it is the same format, and sealing it again would spend another
      // ratchet step for nothing.
      await forgetPeerAccessKey(peerUserId);
    }
  }
  return deliverIdentified(peerUserId, envelope, expiresAt, silent);
}

function serverExpiry(ttlSeconds: number, options: SendOptions): string {
  const serverTtl = Math.min(ttlSeconds, options.serverTtlSeconds ?? ttlSeconds);
  return new Date(Date.now() + serverTtl * 1000).toISOString();
}

async function viaOldConversation(
  channelId: string,
  peerUserId: string,
  plaintext: string,
  ttlSeconds: number,
  options: SendOptions,
): Promise<Sent> {
  const envelope = await encryptForPeer(peerUserId, plaintext);
  return sendMessage(channelId, envelope, ttlSeconds, options);
}

export async function sendDirect(
  channelId: string,
  peerUserId: string,
  plaintext: string,
  ttlSeconds: number = DEFAULT_MESSAGE_TTL_SECONDS,
  options: SendOptions = {},
): Promise<Sent> {
  const selfUserId = getCurrentUserId();
  // A conversation that exists only on phones came through a mailbox, and
  // has no old channel to fall back to.
  const local = isLocalOnlyConversationId(channelId);

  // A conversation that began on the server but has since carried mailbox
  // messages (`local`, conversationsStore) is kept even after its server
  // channel goes. If the other person no longer has a mailbox, they did
  // have one, and accounts do not lose theirs: it was deleted, or expelled
  // (migration 0051). Their old channel went with it, so the old path
  // would only fail on a policy error nobody can read. Said as the mailbox
  // door says it, so the conversation can explain it (ConversationScreen).
  // Asked once more, directly: peerHasMailbox answers "no" when it cannot
  // reach the server, and a dropped connection is not a closed account.
  if (
    !local &&
    canSendSealed() &&
    selfUserId &&
    !options.oldPathOnly &&
    useConversationsStore.getState().conversations.find((c) => c.channelId === channelId)?.local === true &&
    !(await peerHasMailbox(peerUserId)) &&
    !(await mailboxAcceptsSealed(peerUserId))
  ) {
    throw new Error('no_mailbox');
  }

  if (
    !canSendSealed() ||
    !selfUserId ||
    (options.oldPathOnly && !local) ||
    !(local || (await peerHasMailbox(peerUserId)))
  ) {
    if (local) throw new Error('this conversation needs sealed sending, which is not available');
    return viaOldConversation(channelId, peerUserId, plaintext, ttlSeconds, options);
  }

  let certificate: string;
  try {
    certificate = await getSenderCertificate(selfUserId);
  } catch (error) {
    // Without a certificate nothing can be sealed, and every inbox envelope
    // is sealed (both doors). The old conversation still works where there
    // is one.
    if (local) throw error;
    console.warn('[send] no sender certificate; using the old conversation', error);
    return viaOldConversation(channelId, peerUserId, plaintext, ttlSeconds, options);
  }

  // Never hand the key to someone blocked: rotating it on block (keyRotation.ts)
  // would be undone by the next message that reached them.
  const blocked = useBlockedPeersStore.getState().isBlocked(peerUserId);
  const withKey = withMailboxFields(plaintext, { accessKey: blocked ? undefined : await getOwnAccessKey() });
  const expiresAt = serverExpiry(ttlSeconds, options);
  // Silent also when they muted this conversation (D6, quietRequests.ts).
  const silent = (options.silent ?? false) || (await wantsQuietDirect(peerUserId));
  const row = await sealAndDeliver(peerUserId, withKey, certificate, expiresAt, silent);

  if (!local) {
    // From now on this conversation lives on the phones: kept by the launch
    // reconcile even if its server channel goes (conversationsStore, `local`).
    useConversationsStore.getState().markLocal(channelId);
    keepChannel(channelId);
  }
  return { ...row, expiresAt };
}

/**
 * Sends a group message through every other member's mailbox, or returns
 * null when it has to go the old way: some member is still on a build
 * without a mailbox (then the old row is the only thing they can read, and
 * everyone gets that, section 10), or this phone cannot seal.
 *
 * One sealed copy per member, as the old path already encrypted one per
 * member; what changes is that each copy goes to its own mailbox instead of
 * one row holding all of them, so the server no longer sees a group's
 * traffic as a group's. A member who cannot be reached is skipped, as
 * before (sendToGroup.ts).
 */
export async function sendGroupThroughMailboxes(
  groupId: string,
  recipients: string[],
  plaintext: string,
  ttlSeconds: number,
  options: SendOptions,
): Promise<Sent | null> {
  const selfUserId = getCurrentUserId();
  if (!canSendSealed() || !selfUserId || recipients.length === 0 || options.oldPathOnly) return null;

  const everyoneHasOne = await Promise.all(recipients.map((member) => peerHasMailbox(member)));
  if (everyoneHasOne.includes(false)) return null;

  let certificate: string;
  try {
    certificate = await getSenderCertificate(selfUserId);
  } catch (error) {
    console.warn('[send] no sender certificate; group goes the old way', error);
    return null;
  }

  const sharedMessageId = Crypto.randomUUID().toLowerCase();
  const withFields = withMailboxFields(plaintext, {
    accessKey: await getOwnAccessKey(),
    groupId,
    sharedMessageId,
  });
  // A group can hold someone this person blocked. Their copy goes without
  // the key, so blocking (which changes it) is not undone through the group:
  // they can still deliver, but only identified, where blocking is enforced.
  const blockedIds = useBlockedPeersStore.getState().blockedPeerIds;
  const withoutKey = withMailboxFields(plaintext, { groupId, sharedMessageId });
  const expiresAt = serverExpiry(ttlSeconds, options);
  // Members who muted this group get their copy silent (D6).
  const quiet = await quietMembersOf(groupId);

  let delivered = 0;
  let lastError: unknown = null;
  // One after another rather than all at once: each member's session is
  // its own, but the mailbox rate limit and a slow connection are shared,
  // and a group is at most ten people.
  for (const member of recipients) {
    try {
      const copy = blockedIds.includes(member) ? withoutKey : withFields;
      await sealAndDeliver(member, copy, certificate, expiresAt, (options.silent ?? false) || quiet.has(member));
      delivered += 1;
    } catch (error) {
      lastError = error;
      console.error('[send] skipping unreachable member', member, error);
    }
  }
  // Nobody got it: the reason is passed on, so a restricted account still
  // sees why (ConversationScreen matches on `account_restricted`).
  if (delivered === 0) throw lastError ?? new Error('No group member could be reached');

  keepChannel(groupId);
  return { id: sharedMessageId, createdAt: new Date().toISOString(), expiresAt };
}

/**
 * Whether a photo or file for these recipients should be stored the new way
 * (a random name, uploaded first, migration 0049), decided before anything
 * is sent. True when everyone receiving runs a build with a mailbox: their
 * apps read the name from the message, whichever way the message itself
 * then travels (even the old way, if this phone has no certificate at that
 * moment). False sends the attachment the old way, named after its row, and
 * the message must then take the old path too (`oldPathOnly`), or there
 * would be no row to name it after.
 */
export async function attachmentsGoByMailbox(channelId: string, recipients: string[]): Promise<boolean> {
  if (isLocalOnlyConversationId(channelId)) return true;
  if (!canSendSealed() || recipients.length === 0) return false;
  const answers = await Promise.all(recipients.map((peer) => peerHasMailbox(peer)));
  return !answers.includes(false);
}

/** Account deleted or wiped: nothing about who has a mailbox outlives it. */
export function forgetMailboxRoutes(): void {
  hasMailbox.clear();
  checkedWithout.clear();
  notedChannels.clear();
}

/**
 * How messages to this person go right now, for the seal at the top of a
 * one-to-one conversation (Seixo 2.0, ConversationScreen):
 *
 * - `sealed`: through their mailbox, sender sealed. This phone holds their
 *   access key, so the next message goes the way the next one will.
 * - `firstIdentified`: they have a mailbox, but their key has not reached
 *   this phone yet (no message from them since they updated, or they changed
 *   it). The next message goes identified; sealed from their reply on.
 * - `old`: they are on a version without a mailbox; the old path.
 * - `null`: nothing worth saying, or nothing certain. The demo account (old
 *   path on purpose, not "an older version"); this phone unable to seal; a
 *   conversation that moved to mailboxes whose person no longer has one
 *   (account gone: the send itself explains that); and any failure to ask
 *   the server, so a dropped connection never reads as "older version".
 */
export type DirectRoute = 'sealed' | 'firstIdentified' | 'old' | null;

export async function directRoute(channelId: string, peerUserId: string): Promise<DirectRoute> {
  const self = getCurrentUserId();
  if (!self || peerUserId === self || peerUserId === DEMO_ACCOUNT_ID || !canSendSealed()) return null;
  let viaMailbox = isLocalOnlyConversationId(channelId) || (await peerHasMailbox(peerUserId));
  if (!viaMailbox) {
    // peerHasMailbox also says no when it could not ask; ask once more,
    // letting a failure through as "say nothing".
    try {
      viaMailbox = await mailboxAcceptsSealed(peerUserId);
    } catch {
      return null;
    }
  }
  if (!viaMailbox) {
    const marked = useConversationsStore.getState().conversations.find((c) => c.channelId === channelId)?.local;
    return marked ? null : 'old';
  }
  return (await getPeerAccessKey(peerUserId)) ? 'sealed' : 'firstIdentified';
}
