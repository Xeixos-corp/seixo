import type { RealtimeChannel } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { supabase } from './supabaseClient';
import { bytesToBase64 } from '../messaging/gifMetadata';
import { base64ToBytes } from '../messaging/jpegMetadata';

/**
 * This account's mailbox (Seixo 2.0, docs/seixo-2.0.md section 4, migration
 * 0047): where messages addressed to it wait, with no sender and no
 * conversation on them, until this phone takes them and deletes them.
 */

// --- The access key ---------------------------------------------------------
//
// 16 random bytes that let someone deliver to this mailbox without logging
// in (sealed). Given to contacts inside encrypted messages (step 5); the
// server keeps only its SHA-256. In the secure store because whoever holds
// it can fill this mailbox, and on this device only: a phone restored from a
// recovery backup makes a new one, and contacts fall back to identified
// delivery until it reaches them.

const ACCESS_KEY_STORAGE = 'seixo.mailbox.accessKey.v1';
const SECURE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

/** This account's access key, base64, made on first use. */
export async function getOwnAccessKey(): Promise<string> {
  const existing = await SecureStore.getItemAsync(ACCESS_KEY_STORAGE, SECURE_OPTIONS);
  if (existing) return existing;
  const fresh = bytesToBase64(Crypto.getRandomBytes(16));
  await SecureStore.setItemAsync(ACCESS_KEY_STORAGE, fresh, SECURE_OPTIONS);
  // Read back before use: a key that was never stored would be published and
  // then lost, and every contact's sealed delivery would start failing.
  const readBack = await SecureStore.getItemAsync(ACCESS_KEY_STORAGE, SECURE_OPTIONS);
  if (readBack !== fresh) throw new Error('could not store the mailbox access key');
  return fresh;
}

async function accessKeyHashHex(accessKeyBase64: string): Promise<string> {
  const key = base64ToBytes(accessKeyBase64);
  // Copied into a plain ArrayBuffer: digest() will not take a view that
  // could be backed by shared memory.
  const plain = new Uint8Array(new ArrayBuffer(key.length));
  plain.set(key);
  const digest = new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, plain));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

let registeredFor: string | null = null;

/**
 * Creates this account's mailbox, or brings its key hash up to date. Once
 * it exists, phones running 2.0 write to it instead of the old conversation
 * (section 10, the transition), so it is only called by a build that also
 * reads it.
 */
export async function ensureMailbox(userId: string): Promise<void> {
  if (registeredFor === userId) return;
  const hash = await accessKeyHashHex(await getOwnAccessKey());
  const { error } = await supabase.from('mailboxes').upsert(
    {
      owner_id: userId,
      // bytea through PostgREST: the hex form Postgres accepts.
      access_key_hash: `\\x${hash}`,
      accepts_sealed: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'owner_id' },
  );
  if (error) throw new Error(`could not register the mailbox: ${error.message}`);
  registeredFor = userId;
}

/**
 * A new access key, for when someone who holds the old one must lose it
 * (blocking, step 6). The new hash is on the server before this returns, so
 * from that moment the old key opens nothing; contacts learn the new one
 * from the next message this phone sends them (keyRotation.ts tells them
 * at once). Should the upload fail, the new key is already stored and
 * `registeredFor` is cleared, so the next launch's ensureMailbox puts it up.
 */
export async function rotateOwnAccessKey(userId: string): Promise<void> {
  const fresh = bytesToBase64(Crypto.getRandomBytes(16));
  await SecureStore.setItemAsync(ACCESS_KEY_STORAGE, fresh, SECURE_OPTIONS);
  const readBack = await SecureStore.getItemAsync(ACCESS_KEY_STORAGE, SECURE_OPTIONS);
  if (readBack !== fresh) throw new Error('could not store the new mailbox access key');
  registeredFor = null;
  await ensureMailbox(userId);
}

/** Called when the account is deleted. The mailbox itself goes with the identity (cascade). */
export async function forgetMailbox(): Promise<void> {
  registeredFor = null;
  await SecureStore.deleteItemAsync(ACCESS_KEY_STORAGE, SECURE_OPTIONS).catch(() => {});
}

// --- The inbox --------------------------------------------------------------

export type InboxRow = {
  id: string;
  envelope: string;
  /** Which door it came through: false = identified (a first contact). */
  sealed: boolean;
  /** Set by the server: the moment the sender's certificate is judged at. */
  createdAt: string;
  expiresAt: string;
};

function toRow(row: Record<string, unknown>): InboxRow {
  return {
    id: row.id as string,
    envelope: row.envelope as string,
    sealed: row.sealed as boolean,
    createdAt: row.created_at as string,
    expiresAt: row.expires_at as string,
  };
}

/**
 * Everything waiting, oldest first (ingest order decides the ratchet's
 * order). Unlike the old per-conversation fetch there is nothing to skip:
 * whatever is here has not been taken yet, because taking deletes it.
 */
export async function fetchInbox(): Promise<InboxRow[]> {
  const { data, error } = await supabase
    .from('inbox')
    .select('id, envelope, sealed, created_at, expires_at')
    .order('created_at', { ascending: true })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []).map(toRow);
}

async function fetchInboxRow(id: string): Promise<InboxRow | null> {
  const { data, error } = await supabase
    .from('inbox')
    .select('id, envelope, sealed, created_at, expires_at')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toRow(data) : null;
}

/** Takes a row off the server once this phone has it, or has given up on it (D4). */
export async function deleteInboxRow(id: string): Promise<void> {
  const { error } = await supabase.from('inbox').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/**
 * New rows as they arrive. One subscription for everything, where the old
 * path needed one per conversation. Returns an unsubscribe function.
 */
export function subscribeToInbox(
  userId: string,
  onRow: (row: InboxRow) => void,
  onUnhealthy?: () => void,
): () => void {
  const channel: RealtimeChannel = supabase
    // Unique per subscription: supabase-js reuses a channel object for a
    // topic it knows, and a second .on() after subscribe() throws (see
    // transport/messages.ts for how that bit before).
    .channel(`inbox-${userId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'inbox', filter: `recipient_id=eq.${userId}` },
      (payload) => {
        const row = payload.new as Record<string, unknown>;
        // Realtime drops large values (a voice message), leaving the id:
        // fetch the row instead, exactly as the old path does.
        if (typeof row.envelope !== 'string') {
          fetchInboxRow(row.id as string)
            .then((full) => {
              if (full) onRow(full);
            })
            .catch((error) => console.error('[inbox] could not fetch truncated row', error));
          return;
        }
        onRow(toRow(row));
      },
    )
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        onUnhealthy?.();
      }
    });
  return () => {
    void supabase.removeChannel(channel);
  };
}
