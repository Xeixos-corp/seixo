import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useProfileStore, hasProfile } from '../store/profileStore';
import { useConversationsStore, type Conversation } from '../store/conversationsStore';
import { useBlockedPeersStore } from '../store/blockedPeersStore';
import { useMessagesStore } from '../store/messagesStore';
import { encodePayload, type ProfilePayload } from '../messaging/payload';
import { encryptForPeer } from '../messaging/encryptForPeer';
import { sendMessage } from '../transport/messages';
import { getCurrentUserId } from '../identity/currentUser';
import { DEMO_ACCOUNT_ID } from '../config/support';

/**
 * Keeps each person's copy of this phone's profile as the owner chose
 * (1.21.0): sends it to whoever should see it and has not got the latest,
 * and takes it back from whoever should no longer see it.
 *
 * Every send is an ordinary silent message in the one-to-one conversation,
 * encrypted like any other, so the server sees a row and nothing in it. Old
 * builds receive it as a message with no text, which they already drop
 * without showing or notifying.
 *
 * Never to the demo account: its messages are read on the server (that is
 * disclosed), and a face is not something to hand to it.
 */

/** As long as the longest message timer: a phone away a week still gets it. */
const PROFILE_SERVER_TTL_SECONDS = 7 * 24 * 60 * 60;

let running = false;
let again = false;

function sharesWith(peerUserId: string): boolean {
  const profile = useProfileStore.getState();
  if (!hasProfile(profile)) return false;
  if (profile.audience === 'contacts') return true;
  if (profile.audience === 'some') return profile.allowedPeerIds.includes(peerUserId);
  return false;
}

async function send(conversation: Conversation, profile: ProfilePayload): Promise<void> {
  const envelope = await encryptForPeer(conversation.peerUserId, encodePayload({ text: '', profile }));
  const sent = await sendMessage(conversation.channelId, envelope, PROFILE_SERVER_TTL_SECONDS, { silent: true });
  // Remembered, so its echo from the server is recognised rather than
  // decrypted: this phone cannot decrypt what it sent.
  useMessagesStore.getState().addMessage(conversation.channelId, {
    id: sent.id,
    createdAt: sent.createdAt,
    expiresAt: sent.expiresAt,
    plaintext: '',
    isMine: true,
    isControl: true,
  });
}

async function pass(): Promise<void> {
  if (!getCurrentUserId()) return;
  const blocked = useBlockedPeersStore.getState();
  const direct = useConversationsStore
    .getState()
    .conversations.filter(
      (c) => !c.isGroup && c.peerUserId && c.peerUserId !== DEMO_ACCOUNT_ID && !blocked.isBlocked(c.peerUserId),
    );
  for (const conversation of direct) {
    const peer = conversation.peerUserId;
    const profile = useProfileStore.getState();
    const sent = profile.sentByPeer[peer];
    try {
      if (sharesWith(peer)) {
        if (sent === profile.updatedAt) continue;
        await send(conversation, {
          name: profile.name.trim() || undefined,
          photoBase64: profile.photoBase64,
          updatedAt: profile.updatedAt,
        });
        useProfileStore.getState().markSent(peer, profile.updatedAt);
      } else if (sent && sent !== 'removed') {
        await send(conversation, { removed: true });
        useProfileStore.getState().markSent(peer, 'removed');
      }
    } catch (error) {
      // Tried again on the next change or the next time the app opens.
      console.warn('[profile] could not update', peer.slice(0, 8), error instanceof Error ? error.message : error);
    }
  }
}

export async function syncProfiles(): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    do {
      again = false;
      await pass();
    } while (again);
  } finally {
    running = false;
  }
}

/** Mounted once, in App: syncs on start, on any change, and on return. */
export function useProfileSync(): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Waits a moment, so typing a name sends one update, not one per letter.
    const soon = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void syncProfiles(), 2500);
    };
    soon();
    const offProfile = useProfileStore.subscribe(soon);
    const offConversations = useConversationsStore.subscribe((state, previous) => {
      if (state.conversations !== previous.conversations) soon();
    });
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') soon();
    });
    return () => {
      if (timer) clearTimeout(timer);
      offProfile();
      offConversations();
      appState.remove();
    };
  }, []);
}
