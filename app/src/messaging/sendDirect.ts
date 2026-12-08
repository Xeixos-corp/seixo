import { sealMessage, sealedSenderAvailable } from '../crypto';
import { getSenderCertificate } from '../crypto/senderCertificate';
import { getCurrentUserId } from '../identity/currentUser';
import { isLocalOnlyConversationId } from '../store/conversationsStore';
import { BadAccessKeyError, deliverIdentified, deliverSealed, mailboxAcceptsSealed } from '../transport/delivery';
import { getOwnAccessKey } from '../transport/mailbox';
import { DEFAULT_MESSAGE_TTL_SECONDS, sendMessage } from '../transport/messages';
import { forgetPeerAccessKey, getPeerAccessKey } from '../transport/peerAccessKeys';
import { encryptForPeer, REMOTE_DEVICE_ID, withSession } from './encryptForPeer';
import { withAccessKey } from './payload';

/**
 * Sends one already-encoded payload to one person (Seixo 2.0, step 5,
 * docs/seixo-2.0.md 10). The single place that decides, per message, which
 * way it goes:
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
 * Returns the row's id and times, like the old sendMessage, so callers that
 * record their own message keep working unchanged.
 */

export type SendOptions = {
  silent?: boolean;
  /** How long the server keeps it, when shorter than the device lifetime. */
  serverTtlSeconds?: number;
};

export type Sent = { id: string; createdAt: string; expiresAt: string };

/** How long a "no mailbox" answer is trusted before asking again. */
const NO_MAILBOX_RECHECK_MS = 10 * 60 * 1000;

/** Peers known to have a mailbox (it does not go away), and when others were last checked. */
const hasMailbox = new Set<string>();
const checkedWithout = new Map<string, number>();

async function peerHasMailbox(channelId: string, peerUserId: string): Promise<boolean> {
  // A conversation that exists only on phones came through a mailbox, and
  // has no old channel to fall back to.
  if (isLocalOnlyConversationId(channelId)) return true;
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
    // Unknown is treated as "no": the old conversation still reaches a
    // phone on 2.0, which reads both until release B.
    console.warn('[send] could not ask about a mailbox', error);
    return false;
  }
  checkedWithout.set(peerUserId, Date.now());
  return false;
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
  const local = isLocalOnlyConversationId(channelId);

  if (!sealedSenderAvailable() || !selfUserId || !(await peerHasMailbox(channelId, peerUserId))) {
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

  const withKey = withAccessKey(plaintext, await getOwnAccessKey());
  const envelope = await withSession(peerUserId, () =>
    sealMessage(peerUserId, REMOTE_DEVICE_ID, withKey, certificate),
  );

  const serverTtl = Math.min(ttlSeconds, options.serverTtlSeconds ?? ttlSeconds);
  const expiresAt = new Date(Date.now() + serverTtl * 1000).toISOString();
  const silent = options.silent ?? false;

  const peerKey = await getPeerAccessKey(peerUserId);
  if (peerKey) {
    try {
      const row = await deliverSealed(peerUserId, peerKey, envelope, expiresAt, silent);
      return { ...row, expiresAt };
    } catch (error) {
      if (!(error instanceof BadAccessKeyError)) throw error;
      // They made a new key. The same envelope goes through the other door:
      // it is the same format, and sealing it again would spend another
      // ratchet step for nothing.
      await forgetPeerAccessKey(peerUserId);
    }
  }
  const row = await deliverIdentified(peerUserId, envelope, expiresAt, silent);
  return { ...row, expiresAt };
}

/** Account deleted or wiped: nothing about who has a mailbox outlives it. */
export function forgetMailboxRoutes(): void {
  hasMailbox.clear();
  checkedWithout.clear();
}
