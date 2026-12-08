import AsyncStorage from '@react-native-async-storage/async-storage';
import { ACCESS_KEY_SHAPE } from '../messaging/payload';

/**
 * Contacts' mailbox access keys (Seixo 2.0, docs/seixo-2.0.md 3.2), learned
 * from inside their messages (payload field `y`). Holding someone's key is
 * what lets this phone deliver to them sealed, without logging in.
 *
 * In AsyncStorage rather than the secure store: one secure-store entry per
 * contact would be slow to read on every send, and a key here only lets its
 * holder put messages in that person's mailbox, which the server still
 * limits (D8) and which the owner can revoke by making a new key. It goes
 * with the rest of AsyncStorage on a panic wipe.
 */
const STORAGE_KEY = 'seixo.peerAccessKeys.v1';

let keys: Record<string, string> | null = null;
let loading: Promise<Record<string, string>> | null = null;

async function load(): Promise<Record<string, string>> {
  if (keys) return keys;
  loading ??= AsyncStorage.getItem(STORAGE_KEY)
    .then((raw) => {
      const parsed = raw ? (JSON.parse(raw) as unknown) : null;
      keys = parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
      return keys;
    })
    .catch(() => {
      keys = {};
      return keys;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

async function save(): Promise<void> {
  if (keys) await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(keys)).catch(() => {});
}

export async function getPeerAccessKey(peerUserId: string): Promise<string | null> {
  const all = await load();
  return all[peerUserId] ?? null;
}

/** From a message that person sent. Written only when it changed. */
export async function rememberPeerAccessKey(peerUserId: string, accessKey: string): Promise<void> {
  if (!ACCESS_KEY_SHAPE.test(accessKey)) return;
  const all = await load();
  if (all[peerUserId] === accessKey) return;
  all[peerUserId] = accessKey;
  await save();
}

/**
 * The server refused the key: that person made a new one (they blocked
 * someone, or restored onto a new phone). Sending falls back to identified
 * until their next message brings the new key.
 */
export async function forgetPeerAccessKey(peerUserId: string): Promise<void> {
  const all = await load();
  if (!(peerUserId in all)) return;
  delete all[peerUserId];
  await save();
}

/** Account deleted. */
export async function forgetAllPeerAccessKeys(): Promise<void> {
  keys = {};
  await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
}
