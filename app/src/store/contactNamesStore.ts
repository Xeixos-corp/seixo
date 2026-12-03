import { create } from 'zustand';
import { visibleProfile } from './peerProfilesStore';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useConversationsStore, peerNickname, type Conversation } from './conversationsStore';

/**
 * Names given to people met in groups, kept only on this phone.
 *
 * A name used to live only on a one-to-one conversation (conversationsStore,
 * `nickname`), so someone you share a group with but have never written to
 * alone had no way to be named, and their messages in the group showed no
 * name at all (Bruno, 2026-11-25, in a family group). Names never leave the
 * phone, as before: the server knows people only by their random id.
 */
type ContactNamesState = {
  names: Record<string, string>;
  setName: (peerUserId: string, name: string) => void;
};

export const useContactNamesStore = create<ContactNamesState>()(
  persist(
    (set) => ({
      names: {},
      setName: (peerUserId, name) =>
        set((state) => {
          const trimmed = name.trim();
          const names = { ...state.names };
          if (trimmed) names[peerUserId] = trimmed;
          else delete names[peerUserId];
          return { names };
        }),
    }),
    { name: 'contact-names-store', storage: createJSONStorage(() => AsyncStorage) },
  ),
);

/**
 * What to call someone: the name given to your one-to-one conversation with
 * them, else a name given to them in a group, else nothing (the caller shows
 * the start of their id).
 */
export function personName(
  conversations: Conversation[],
  names: Record<string, string>,
  peerUserId: string,
): string | undefined {
  return peerNickname(conversations, peerUserId) ?? names[peerUserId] ?? visibleProfile(peerUserId)?.name;
}

/**
 * Names a person. Where there is a one-to-one conversation with them, that is
 * where the name goes, so it shows in the list too; otherwise it is kept here.
 */
export function namePerson(peerUserId: string, name: string): void {
  const direct = useConversationsStore
    .getState()
    .conversations.find((c) => !c.isGroup && c.peerUserId === peerUserId);
  if (direct) useConversationsStore.getState().setConversationNickname(direct.channelId, name);
  else useContactNamesStore.getState().setName(peerUserId, name);
}
