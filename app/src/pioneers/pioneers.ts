import { Platform } from 'react-native';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { supabase } from '../transport/supabaseClient';

/**
 * The Pioneiro badge (2.1.0): a small stone beside the name of the people
 * Bruno thanks for bringing others to Seixo.
 *
 * Who has it is decided on Bruno's PC (tools/pioneiros.mjs), which signs a
 * list and stores it on the server (supabase/migrations/0053_pioneer_list.sql).
 * Every app reads that same list and checks the signature here, against the
 * key below, before believing a word of it: the server only keeps the list
 * and could not add anyone. A list with a lower version than the one already
 * held is ignored, so an old one cannot bring back a badge taken away.
 *
 * The list holds hashes, not ids: this phone hashes the ids it knows and
 * looks them up. Nothing about who this phone talks to leaves it, since every
 * app reads the whole list.
 */

// Must equal PUBLIC_KEY in tools/pioneiros.mjs and in
// supabase/functions/publish-pioneers/index.ts. Public by design; the private
// half is only in Bruno's password manager.
const PIONEER_PUBLIC_KEY = 'exj5cnFJwldF0t7+7WoayUIjInbKcpf4kF1mPft4tCY=';
const FORMAT = 'seixo-pioneiros-1';
const HASH_PREFIX = 'seixo-pioneiro:';
const HASH = /^[0-9a-f]{32}$/;

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Same as tools/pioneiros.mjs: SHA-256 of a fixed prefix and the id, first 16 bytes, hex. */
const hashCache = new Map<string, string>();
export function pioneerHash(userId: string): string {
  const id = userId.toLowerCase();
  let hash = hashCache.get(id);
  if (!hash) {
    hash = bytesToHex(sha256(utf8ToBytes(HASH_PREFIX + id))).slice(0, 32);
    hashCache.set(id, hash);
  }
  return hash;
}

/** The pioneers in a list, or null if Bruno did not sign it or it is not a list. */
export function readSignedList(
  list: string,
  signature: string,
): { version: number; pioneers: string[] } | null {
  try {
    if (!ed25519.verify(fromBase64(signature), utf8ToBytes(list), fromBase64(PIONEER_PUBLIC_KEY))) return null;
    const parsed = JSON.parse(list) as { format?: unknown; version?: unknown; pioneers?: unknown };
    if (
      parsed.format !== FORMAT ||
      typeof parsed.version !== 'number' ||
      !Number.isSafeInteger(parsed.version) ||
      !Array.isArray(parsed.pioneers) ||
      !parsed.pioneers.every((p) => typeof p === 'string' && HASH.test(p))
    ) {
      return null;
    }
    return { version: parsed.version, pioneers: parsed.pioneers as string[] };
  } catch {
    return null;
  }
}

// Read when the list opens and when the app comes back, but not more than
// this often: one small row, and a badge a few hours late harms no one.
const REFRESH_EVERY_MS = 30 * 60 * 1000;
let lastRefreshAt = 0;

/**
 * The badge is shown on Android only. Apple rejected iOS 2.1.0 under
 * guideline 4.3(a) on 2026-12-14 and kept the rejection after our reply;
 * the badge was the one new thing a reviewer could take for a reward or for
 * Signal's donor badges, so Bruno took it out of the iPhone app (2.1.1)
 * rather than argue. On iOS the list is never fetched and nobody has it.
 */
export const PIONEER_BADGE_SHOWN = Platform.OS !== 'ios';

type PioneersState = {
  version: number;
  pioneers: string[];
  /** This account was told it became a Pioneiro (once, not every launch). */
  toldSelf: boolean;
  refresh: () => Promise<void>;
  markToldSelf: () => void;
};

export const usePioneersStore = create<PioneersState>()(
  persist(
    (set, get) => ({
      version: 0,
      pioneers: [],
      toldSelf: false,
      refresh: async () => {
        if (!PIONEER_BADGE_SHOWN) return;
        if (Date.now() - lastRefreshAt < REFRESH_EVERY_MS) return;
        lastRefreshAt = Date.now();
        const { data, error } = await supabase.from('pioneer_list').select('list, signature').maybeSingle();
        if (error || !data) return;
        const read = readSignedList(data.list as string, data.signature as string);
        if (!read || read.version < get().version) return;
        set({ version: read.version, pioneers: read.pioneers });
      },
      markToldSelf: () => set({ toldSelf: true }),
    }),
    {
      name: 'pioneers',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({ version: state.version, pioneers: state.pioneers, toldSelf: state.toldSelf }),
    },
  ),
);

/** Whether this account holds the badge, as of the last list this phone checked. */
export function useIsPioneer(userId: string | null | undefined): boolean {
  return usePioneersStore((state) =>
    PIONEER_BADGE_SHOWN && userId ? state.pioneers.length > 0 && state.pioneers.includes(pioneerHash(userId)) : false,
  );
}
