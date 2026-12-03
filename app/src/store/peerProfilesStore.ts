import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type PeerProfile = { name?: string; photoBase64?: string; updatedAt: string };

/**
 * Profiles other people chose to show this phone (1.21.0). They arrive
 * encrypted, in their one-to-one conversation, and live only here.
 *
 * A name given here (a nickname) always wins over the name someone gives
 * themselves. `hidden` is the person's own choice not to see someone's
 * profile any more, kept even if a new one arrives.
 */
type PeerProfilesState = {
  profiles: Record<string, PeerProfile>;
  hidden: string[];
  apply: (peerUserId: string, profile: PeerProfile | null) => void;
  setHidden: (peerUserId: string, hidden: boolean) => void;
  forget: (peerUserId: string) => void;
};

export const usePeerProfilesStore = create<PeerProfilesState>()(
  persist(
    (set) => ({
      profiles: {},
      hidden: [],
      apply: (peerUserId, profile) =>
        set((state) => {
          const profiles = { ...state.profiles };
          if (!profile) {
            delete profiles[peerUserId];
            return { profiles };
          }
          // Out-of-order delivery must not bring an older photo back.
          const current = profiles[peerUserId];
          if (current && Date.parse(current.updatedAt) > Date.parse(profile.updatedAt)) return state;
          profiles[peerUserId] = profile;
          return { profiles };
        }),
      setHidden: (peerUserId, hidden) =>
        set((state) => ({
          hidden: hidden
            ? [...new Set([...state.hidden, peerUserId])]
            : state.hidden.filter((id) => id !== peerUserId),
        })),
      forget: (peerUserId) =>
        set((state) => {
          const profiles = { ...state.profiles };
          delete profiles[peerUserId];
          return { profiles };
        }),
    }),
    { name: 'peer-profiles', storage: createJSONStorage(() => AsyncStorage) },
  ),
);

/** The profile to show for someone, unless the person hid it. */
export function visibleProfile(peerUserId: string | undefined): PeerProfile | undefined {
  if (!peerUserId) return undefined;
  const state = usePeerProfilesStore.getState();
  if (state.hidden.includes(peerUserId)) return undefined;
  return state.profiles[peerUserId];
}

/** The same, as a hook, so a screen redraws when a profile arrives. */
export function useVisibleProfile(peerUserId: string | undefined): PeerProfile | undefined {
  return usePeerProfilesStore((state) =>
    peerUserId && !state.hidden.includes(peerUserId) ? state.profiles[peerUserId] : undefined,
  );
}
