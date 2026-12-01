import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { fetchAnnouncementFeed, type Announcement } from '../transport/announcements';

/**
 * The official Seixo conversation: the notices, as messages (Bruno,
 * 2026-12-01). It replaces the dismissible card.
 *
 * `items` is only the last answer from the server, replaced whole on every
 * read, so that the server stays the truth: a notice it no longer serves
 * disappears here too. It is kept between launches only so the conversation
 * is not empty while offline. `readIds` is the one thing that is this
 * phone's own, and it never leaves it.
 */
type SeixoNewsState = {
  items: Announcement[];
  readIds: string[];
  refresh: (language: string) => Promise<void>;
  markAllRead: () => void;
};

export const useSeixoNewsStore = create<SeixoNewsState>()(
  persist(
    (set, get) => ({
      items: [],
      readIds: [],
      refresh: async (language) => {
        const version = Constants.expoConfig?.version ?? '0.0.0';
        const feed = await fetchAnnouncementFeed(language, version);
        if (feed) set({ items: feed });
      },
      markAllRead: () => {
        const ids = get().items.map((item) => item.id);
        // Only ids still being served: the list cannot grow without end.
        set({ readIds: ids });
      },
    }),
    {
      name: 'seixo-news',
      storage: createJSONStorage(() => AsyncStorage),
    },
  ),
);

/** How many notices this phone has not opened yet. */
export function unreadSeixoNews(items: Announcement[], readIds: string[]): number {
  const read = new Set(readIds);
  return items.filter((item) => !read.has(item.id)).length;
}
