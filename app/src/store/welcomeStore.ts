import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

type WelcomeState = {
  /** The 2.0 welcome was shown and closed, or this account began on 2.0. */
  welcome2Seen: boolean;
  markWelcome2Seen: () => void;
};

/**
 * The one-time "welcome to 2.0" (components/Welcome2.tsx).
 *
 * For people who used Seixo before and updated: what changed is the whole
 * point of the release, and nothing in the app would otherwise say so. Not
 * for an account created on this version, which has nothing to compare
 * with: OnboardingScreen marks it seen when it creates one. Someone
 * restoring a backup does see it; they are an earlier user on a new phone.
 */
export const useWelcomeStore = create<WelcomeState>()(
  persist(
    (set) => ({
      welcome2Seen: false,
      markWelcome2Seen: () => set({ welcome2Seen: true }),
    }),
    {
      name: 'welcome',
      storage: createJSONStorage(() => AsyncStorage),
    },
  ),
);
