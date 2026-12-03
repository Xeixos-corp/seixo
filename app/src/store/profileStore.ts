import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Who sees this phone's profile (1.21.0, Bruno 2026-12-02). Nobody until the
 * person chooses otherwise: Seixo accounts are anonymous, and a name or a
 * face is something to give, not something taken by default.
 *
 * 'contacts' is everyone this phone has a one-to-one conversation with;
 * 'some' is the ones picked by hand. Groups never receive it on their own:
 * a stranger in a group sees only the colour and the initial.
 */
export type ProfileAudience = 'nobody' | 'contacts' | 'some';

type ProfileState = {
  name: string;
  /** A small square JPEG, base64, made on this phone. */
  photoBase64?: string;
  audience: ProfileAudience;
  /** For 'some': the people who see it, by account id. */
  allowedPeerIds: string[];
  /** When the name or photo last changed; sent with it, so the newest wins. */
  updatedAt: string;
  /**
   * What each person was last sent: the `updatedAt` of the profile, or
   * 'removed'. Lets the sync send only what changed, and take the profile
   * back from someone who should no longer see it.
   */
  sentByPeer: Record<string, string>;
  setName: (name: string) => void;
  setPhoto: (photoBase64: string | undefined) => void;
  setAudience: (audience: ProfileAudience) => void;
  toggleAllowed: (peerUserId: string) => void;
  markSent: (peerUserId: string, value: string) => void;
};

export const useProfileStore = create<ProfileState>()(
  persist(
    (set) => ({
      name: '',
      photoBase64: undefined,
      audience: 'nobody',
      allowedPeerIds: [],
      updatedAt: new Date(0).toISOString(),
      sentByPeer: {},
      setName: (name) => set({ name: name.slice(0, 40), updatedAt: new Date().toISOString() }),
      setPhoto: (photoBase64) => set({ photoBase64, updatedAt: new Date().toISOString() }),
      setAudience: (audience) => set({ audience }),
      toggleAllowed: (peerUserId) =>
        set((state) => ({
          allowedPeerIds: state.allowedPeerIds.includes(peerUserId)
            ? state.allowedPeerIds.filter((id) => id !== peerUserId)
            : [...state.allowedPeerIds, peerUserId],
        })),
      markSent: (peerUserId, value) =>
        set((state) => ({ sentByPeer: { ...state.sentByPeer, [peerUserId]: value } })),
    }),
    { name: 'own-profile', storage: createJSONStorage(() => AsyncStorage) },
  ),
);

/** Whether there is anything to show at all. */
export function hasProfile(state: { name: string; photoBase64?: string }): boolean {
  return Boolean(state.name.trim() || state.photoBase64);
}
