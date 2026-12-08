import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../transport/supabaseClient';
import { readSenderCertificate, sealedSenderAvailable } from './index';

/**
 * This device's sender certificate (Seixo 2.0, docs/seixo-2.0.md 3.3): the
 * server's signed statement "this account has this identity key until T",
 * attached inside every sealed message so the recipient knows who wrote it.
 *
 * Kept in AsyncStorage rather than the secure store: it is not a secret.
 * Every recipient sees it, and it says nothing the `identities` table does
 * not. Kept at all so the app does not ask the server on every launch, which
 * would be a daily "this account is active" signal sent more often than
 * needed.
 */
const STORAGE_KEY = 'seixo.senderCertificate.v1';

/** Renewed when less than this is left. Certificates last 24 h (D1). */
const RENEW_WHEN_LEFT_MS = 8 * 60 * 60 * 1000;

type Stored = { userId: string; certificate: string; expiresAtMs: number };

let cached: Stored | null = null;
let inFlight: Promise<string> | null = null;

function usable(stored: Stored | null, userId: string): stored is Stored {
  return !!stored && stored.userId === userId && stored.expiresAtMs - Date.now() > RENEW_WHEN_LEFT_MS;
}

async function fetchFresh(userId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('sender-certificate', { body: {} });
  if (error) throw error;
  const certificate = (data as { certificate?: unknown } | null)?.certificate;
  if (typeof certificate !== 'string') throw new Error('sender-certificate returned no certificate');

  // Checked, not trusted: a certificate for another account (a session
  // mix-up after a restore) would make every recipient reject our messages,
  // and the native side would refuse to seal with it anyway.
  const info = readSenderCertificate(certificate);
  if (info.userId !== userId) throw new Error('sender certificate is for another account');

  const stored: Stored = { userId, certificate, expiresAtMs: info.expiresAtMs };
  cached = stored;
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(stored)).catch(() => {});
  return certificate;
}

/**
 * A certificate good for at least the next few hours, fetching a new one
 * only when needed. Concurrent callers share one request.
 */
export async function getSenderCertificate(userId: string): Promise<string> {
  if (!sealedSenderAvailable()) throw new Error('sealed sender not in this build');
  if (usable(cached, userId)) return cached.certificate;

  if (!cached) {
    const raw = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
    if (raw) {
      try {
        cached = JSON.parse(raw) as Stored;
      } catch {
        cached = null;
      }
    }
    if (usable(cached, userId)) return cached.certificate;
  }

  inFlight ??= fetchFresh(userId).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/** Called when the account is deleted: nothing of it should outlive that. */
export async function forgetSenderCertificate(): Promise<void> {
  cached = null;
  await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
}
