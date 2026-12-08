import {
  DEFAULT_TTL_SECONDS,
  localDirectConversationId,
  useConversationsStore,
  type Conversation,
} from '../store/conversationsStore';
import { canSendSealed, peerHasMailbox } from '../messaging/sendDirect';
import { registerIdentity } from './registerIdentity';
import { createDirectChannel } from '../transport/channels';
import { claimPeerPrekeyBundle } from '../transport/identities';
import { establishSession } from '../crypto';

/** Thrown by startConversationWithPeer when peerUserId is the caller's own id. */
export class SelfConversationError extends Error {}

/**
 * Shared by the manual "type a user_id" flow (ConversationListScreen.tsx)
 * and the QR scan flow (ScanQrScreen.tsx) — both end up wanting the exact
 * same sequence (create channel, claim prekey bundle, establish session,
 * record locally), so this exists once instead of twice.
 */
export async function startConversationWithPeer(peerUserId: string): Promise<Conversation> {
  const { userId } = await registerIdentity();
  if (peerUserId === userId) {
    throw new SelfConversationError();
  }

  // Already talking to this person: hand back the existing conversation and
  // touch nothing else.
  //
  // Repeating the sequence below is not merely untidy. claimPeerPrekeyBundle
  // consumes one of the peer's one-time prekeys -- a finite pool -- and
  // establishSession replaces the Double Ratchet state for that peer, which
  // can leave messages already in flight undecryptable. A duplicate
  // conversation in the list was the visible symptom; those were the real
  // cost.
  const existing = useConversationsStore
    .getState()
    .conversations.find((conversation) => conversation.peerUserId === peerUserId);
  if (existing) return existing;

  // Seixo 2.0: with someone who has a mailbox, the conversation exists only
  // on the two phones. No server channel is made, so the server never holds
  // a row saying these two accounts talk; the first message goes identified
  // (or sealed, from an invite that carried the key) and opens it on their
  // side (messaging/inboxSync.ts). Someone still on an old build needs the
  // channel, as before.
  const onPhonesOnly = canSendSealed() && (await peerHasMailbox(peerUserId));
  const channelId = onPhonesOnly ? localDirectConversationId(peerUserId) : await createDirectChannel(peerUserId);
  const bundle = await claimPeerPrekeyBundle(peerUserId);
  establishSession(peerUserId, bundle.deviceId, bundle);

  const conversation: Conversation = {
    channelId,
    peerUserId,
    ttlSeconds: DEFAULT_TTL_SECONDS,
    ...(onPhonesOnly ? { local: true } : {}),
  };
  useConversationsStore.getState().addConversation(conversation);
  // This user chose to start it: calls from this person may ring. Also wins
  // over the realtime arrival of the same channel, which may have landed
  // first marked as someone else's.
  useConversationsStore.getState().markTalked(channelId);
  return conversation;
}
