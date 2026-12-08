import { createClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from './supabaseClient';

/**
 * The two doors into a mailbox (Seixo 2.0, docs/seixo-2.0.md 4, migration
 * 0047). Both take the same sealed envelope; what differs is whether the
 * server learns who is delivering.
 */

/**
 * A client that never has a session. Sealed delivery must not carry a
 * login, or the server would learn the sender of every sealed message from
 * the token on the request, which is the one thing sealing is for.
 * `deliver_sealed` refuses a logged-in caller outright, so a mistake here
 * fails loudly instead of leaking quietly.
 *
 * Its own storage key and nothing persisted, so it never reads or touches
 * the main client's session.
 */
const anonymous = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
    storageKey: 'seixo.sealed-delivery',
  },
});

export type Delivered = { id: string; createdAt: string };

function firstRow(data: unknown): Delivered {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object') throw new Error('delivery returned no row');
  const { id, created_at: createdAt } = row as { id?: unknown; created_at?: unknown };
  if (typeof id !== 'string' || typeof createdAt !== 'string') throw new Error('delivery returned a malformed row');
  return { id, createdAt };
}

export class BadAccessKeyError extends Error {
  constructor() {
    super('bad_access_key');
    this.name = 'BadAccessKeyError';
  }
}

/** Sealed: no login, the recipient's access key instead. */
export async function deliverSealed(
  recipient: string,
  accessKey: string,
  envelope: string,
  expiresAt: string,
  silent: boolean,
): Promise<Delivered> {
  const { data, error } = await anonymous.rpc('deliver_sealed', {
    recipient,
    access_key: accessKey,
    envelope,
    expires_at: expiresAt,
    silent,
  });
  if (error) {
    // The same answer for a wrong key and a mailbox that does not exist, so
    // nobody can probe which accounts exist without a key.
    if (error.message.includes('bad_access_key')) throw new BadAccessKeyError();
    throw new Error(error.message);
  }
  return firstRow(data);
}

/** Identified: logged in, for someone whose access key this phone does not have yet. */
export async function deliverIdentified(
  recipient: string,
  envelope: string,
  expiresAt: string,
  silent: boolean,
): Promise<Delivered> {
  const { data, error } = await supabase.rpc('deliver_identified', {
    recipient,
    envelope,
    expires_at: expiresAt,
    silent,
  });
  // Kept as the server's message: `account_restricted` is matched on by the
  // conversation screen to explain why nothing sends.
  if (error) throw new Error(error.message);
  return firstRow(data);
}

/**
 * Asks call-push to ring someone, not logged in, with their access key
 * (migration 0050): the sealed counterpart of the channel path in
 * calls/callPush.ts, so the server is not told who is calling whom.
 */
export async function requestSealedCallPush(
  recipient: string,
  accessKey: string,
  callId: string,
  cancel: boolean,
): Promise<void> {
  const { error } = await anonymous.functions.invoke('call-push', {
    body: { recipient, access_key: accessKey, call_id: callId, ...(cancel ? { cancel: true } : null) },
  });
  if (error) throw error;
}

/** Whether a person runs a build with a mailbox (section 10, the transition). */
export async function mailboxAcceptsSealed(peerUserId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('mailbox_accepts_sealed', { peer: peerUserId });
  if (error) throw new Error(error.message);
  return data === true;
}

/**
 * Tells the server a channel is still in use though it gets no message rows
 * (migration 0048): without it the hourly purge would remove a group whose
 * traffic all goes through mailboxes, member list and all.
 */
export async function noteChannelUsed(channelId: string): Promise<void> {
  const { error } = await supabase.rpc('note_channel_used', { channel: channelId });
  if (error) throw new Error(error.message);
}
