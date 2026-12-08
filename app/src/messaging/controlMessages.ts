import { getCurrentUserId } from '../identity/currentUser';
import { useBlockedPeersStore } from '../store/blockedPeersStore';
import { isLocalOnlyConversationId, useConversationsStore, type Conversation } from '../store/conversationsStore';
import { fetchChannelMembers } from '../transport/channels';
import { rotateOwnAccessKey } from '../transport/mailbox';
import { encodePayload } from './payload';
import { noteToldQuiet, toldQuiet } from './quietRequests';
import { canSendSealed, peerHasMailbox, sendDirect, sendGroupThroughMailboxes } from './sendDirect';

/**
 * Messages that show nothing, only change what the other phone does (Seixo
 * 2.0, step 6). Both exist because the server, which used to do these
 * things, can no longer tell which conversation a mailbox delivery belongs
 * to.
 */

/**
 * After blocking someone: a new access key, and every contact told it.
 *
 * The blocked person still has the old key, which would let them keep
 * delivering sealed, and a sealed delivery does not say who sent it, so the
 * server could not refuse it. With the key changed they can only deliver
 * identified, where the server knows the sender; and inboxSync drops
 * anything from a blocked sender either way.
 *
 * Contacts are told with a silent message carrying the new key (payload
 * `j`), so their next message does not have to fall back to identified
 * first. Only those reached through mailboxes: anyone still on the old path
 * never uses the key. People known only through groups get it with the next
 * group message. Failures are logged and left: such a contact loses nothing
 * but sealing, once, until the next message reaches them.
 */
export async function rotateKeyAfterBlock(blockedPeerId: string): Promise<void> {
  const self = getCurrentUserId();
  if (!self || !canSendSealed()) return;
  await rotateOwnAccessKey(self);

  const blocked = new Set(useBlockedPeersStore.getState().blockedPeerIds);
  blocked.add(blockedPeerId);
  const notice = encodePayload({ text: '', keyNotice: true });
  const direct = useConversationsStore
    .getState()
    .conversations.filter((c) => !c.isGroup && c.peerUserId !== self && !blocked.has(c.peerUserId));

  for (const conversation of direct) {
    try {
      const viaMailbox =
        isLocalOnlyConversationId(conversation.channelId) || (await peerHasMailbox(conversation.peerUserId));
      if (!viaMailbox) continue;
      await sendDirect(conversation.channelId, conversation.peerUserId, notice, conversation.ttlSeconds, {
        silent: true,
      });
    } catch (error) {
      console.warn('[block] could not send the new key to a contact', error);
    }
  }
}

/**
 * Muting or unmuting a conversation, told to the people in it (D6,
 * quietRequests.ts): their phones then mark what they send here as silent.
 * The old path's server flag is set separately (setChannelMuted), for
 * whoever still sends that way.
 *
 * Throws when a conversation that lives only on phones could not be told,
 * because there nothing else would make muting work. For a conversation
 * still on the server, the flag there already covers the old path, so a
 * failure here is logged and muting stands.
 */
export async function announceQuiet(conversation: Conversation, quiet: boolean): Promise<void> {
  const self = getCurrentUserId();
  if (!self || !canSendSealed()) return;
  const request = encodePayload({ text: '', quietRequest: quiet });
  const local = isLocalOnlyConversationId(conversation.channelId);

  try {
    if (conversation.isGroup) {
      const members = conversation.memberIds ?? (await fetchChannelMembers(conversation.channelId));
      const recipients = members.filter((id) => id !== self);
      // null: some member has no mailbox, so the group still goes the old
      // way, where the server flag does the muting.
      const sent = await sendGroupThroughMailboxes(conversation.channelId, recipients, request, conversation.ttlSeconds, {
        silent: true,
      });
      await noteToldQuiet(conversation.channelId, sent ? recipients : [], quiet);
      return;
    }
    if (!local && !(await peerHasMailbox(conversation.peerUserId))) {
      await noteToldQuiet(conversation.channelId, [], quiet);
      return;
    }
    await sendDirect(conversation.channelId, conversation.peerUserId, request, conversation.ttlSeconds, {
      silent: true,
    });
    await noteToldQuiet(conversation.channelId, [conversation.peerUserId], quiet);
  } catch (error) {
    if (local) throw error;
    console.warn('[mute] could not tell the conversation', error);
  }
}

/**
 * Called when something arrives through a mailbox. If this phone muted that
 * conversation and has not told this person yet (muted before they had a
 * mailbox, or before this phone ran 2.0), it tells them now, only them, so
 * at most this one message rang.
 */
export async function tellIfMuted(conversationId: string, sender: string): Promise<void> {
  const conversation = useConversationsStore.getState().conversations.find((c) => c.channelId === conversationId);
  if (!conversation?.muted || (await toldQuiet(conversationId, sender))) return;
  const self = getCurrentUserId();
  if (!self || !canSendSealed()) return;
  const request = encodePayload({ text: '', quietRequest: true });
  if (conversation.isGroup) {
    const sent = await sendGroupThroughMailboxes(conversationId, [sender], request, conversation.ttlSeconds, {
      silent: true,
    });
    if (!sent) return;
  } else {
    await sendDirect(conversationId, sender, request, conversation.ttlSeconds, { silent: true });
  }
  await noteToldQuiet(conversationId, [sender], true);
}
