import { create } from 'zustand';

/**
 * How far an upload has got, by message id, from 0 to 1.
 *
 * Its own store, in memory only: the messages are written to disk, encrypted,
 * on every change, and a number that moves many times a second has no
 * business there.
 */
type TransferState = {
  progress: Record<string, number>;
  report: (id: string, progress: number) => void;
  done: (id: string) => void;
};

export const useTransferStore = create<TransferState>((set) => ({
  progress: {},
  report: (id, progress) =>
    set((state) => {
      // Whole percents: the screen shows nothing finer.
      const rounded = Math.round(progress * 100) / 100;
      return state.progress[id] === rounded ? state : { progress: { ...state.progress, [id]: rounded } };
    }),
  done: (id) =>
    set((state) => {
      const { [id]: _finished, ...rest } = state.progress;
      return { progress: rest };
    }),
}));
