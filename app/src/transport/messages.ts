import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import { isLocalOnlyConversationId } from '../store/conversationsStore';
import { decodeEnvelope, encodeEnvelope } from '../crypto/messageCodec';
import type { EncryptedEnvelope } from '../crypto';

// Fallback only — real callers pass the conversation's chosen TTL
// (see app/src/store/conversationsStore.ts). The schema requires expires_at
// on every row regardless (supabase/migrations/0001_init.sql), so something
// has to be set even if a caller forgets to pass one.
export const DEFAULT_MESSAGE_TTL_SECONDS = 24 * 60 * 60;

export type FetchedMessage = {
  id: string;
  createdAt: string;
  expiresAt: string;
  /**
   * Exactly what the server stored, undecoded.
   *
   * This used to be a decoded envelope, which quietly assumed every message
   * was one-to-one. A group message is a different shape entirely -- one
   * envelope per member, wrapped together -- and only the ingest layer knows
   * which it is looking at. Decoding here would have to guess.
   */
  ciphertext: string;
};

/**
 * Returns the inserted row's id/createdAt/expiresAt so the sender can record
 * the message locally (with the plaintext it already has) without waiting
 * for — or decrypting — the realtime echo of its own insert. A party can't
 * decrypt its own sent ciphertext (sending and receiving use separate
 * Double Ratchet chain keys), so that echo must never reach decryptMessage.
 */
/**
 * Sends an already-packed ciphertext. Used by group messages, which wrap one
 * envelope per member and so cannot go through the single-envelope path.
 */
export async function sendPackedMessage(
  channelId: string,
  ciphertext: string,
  ttlSeconds: number = DEFAULT_MESSAGE_TTL_SECONDS,
  options: { silent?: boolean; serverTtlSeconds?: number } = {},
): Promise<{ id: string; createdAt: string; expiresAt: string }> {
  const serverTtl = Math.min(ttlSeconds, options.serverTtlSeconds ?? ttlSeconds);
  const expiresAt = new Date(Date.now() + serverTtl * 1000).toISOString();
  const { data, error } = await supabase
    .from('messages')
    .insert({
      channel_id: channelId,
      ciphertext,
      expires_at: expiresAt,
      silent: options.silent ?? false,
    })
    .select('id, created_at, expires_at')
    .single();
  if (error || !data) throw error ?? new Error('Insert returned no row');
  return {
    id: data.id as string,
    createdAt: data.created_at as string,
    expiresAt: data.expires_at as string,
  };
}

export async function sendMessage(
  channelId: string,
  envelope: EncryptedEnvelope,
  ttlSeconds: number = DEFAULT_MESSAGE_TTL_SECONDS,
  options: {
    /**
     * Suppresses the push notification for this row. For things that are not
     * messages -- a reaction, say -- where an alert would be noise. See
     * supabase/migrations/0015_silent_messages.sql for what this costs.
     */
    silent?: boolean;
    /**
     * How long the *server* holds this row, when that should be shorter than
     * how long the message lives on the devices.
     *
     * Used for voice messages: audio is large, and the server is a waiting
     * room rather than an archive, so it keeps a copy for at most a day
     * regardless of the timer the sender chose. The real lifetime travels
     * inside the ciphertext (messaging/payload.ts), so this is all the server
     * ever learns.
     */
    serverTtlSeconds?: number;
  } = {},
): Promise<{ id: string; createdAt: string; expiresAt: string }> {
  const serverTtl = Math.min(ttlSeconds, options.serverTtlSeconds ?? ttlSeconds);
  const expiresAt = new Date(Date.now() + serverTtl * 1000).toISOString();
  const { data, error } = await supabase
    .from('messages')
    .insert({
      channel_id: channelId,
      ciphertext: encodeEnvelope(envelope),
      expires_at: expiresAt,
      silent: options.silent ?? false,
    })
    .select('id, created_at, expires_at')
    .single();
  if (error || !data) {
    throw error ?? new Error('Insert returned no row');
  }
  return {
    id: data.id as string,
    createdAt: data.created_at as string,
    expiresAt: data.expires_at as string,
  };
}

/** Ids per request for the second step below: keeps the URL well under any limit. */
const FETCH_BATCH = 50;

/**
 * Fetches the messages of a channel that this phone does not have yet.
 *
 * In two steps: first only the ids -- a few bytes each -- and then the full
 * rows for the ids `alreadyHave` does not recognise. It used to download
 * every message of every conversation, ciphertext and all, every time the app
 * came back to the foreground. A voice message is up to a megabyte and a
 * group message carries one copy per member, so a handful of people used most
 * of the free plan's 5 GB of monthly egress by September 25th -- almost all of
 * it re-downloading messages the phones had already decrypted.
 */
export async function fetchMessages(
  channelId: string,
  alreadyHave: (id: string) => boolean = () => false,
): Promise<FetchedMessage[]> {
  // A conversation only on the phones (Seixo 2.0) has no rows here: its
  // messages come through the mailbox (messaging/inboxSync.ts).
  if (isLocalOnlyConversationId(channelId)) return [];
  const { data: heads, error: headsError } = await supabase
    .from('messages')
    .select('id')
    .eq('channel_id', channelId);
  if (headsError) throw headsError;

  const missing = (heads ?? []).map((row) => row.id as string).filter((id) => !alreadyHave(id));
  if (missing.length === 0) return [];

  const rows: FetchedMessage[] = [];
  for (let start = 0; start < missing.length; start += FETCH_BATCH) {
    const { data, error } = await supabase
      .from('messages')
      .select('id, ciphertext, created_at, expires_at')
      .in('id', missing.slice(start, start + FETCH_BATCH));
    if (error) throw error;
    for (const row of data ?? []) {
      rows.push({
        id: row.id as string,
        createdAt: row.created_at as string,
        expiresAt: row.expires_at as string,
        ciphertext: row.ciphertext as string,
      });
    }
  }
  // Oldest first, as before: ingest order decides the ratchet's order.
  return rows.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

/**
 * Removes a message from the server outright, ahead of its TTL — the "I sent
 * that by mistake" case. Allowed by the RLS policy any channel member gets
 * ("messages are deletable by channel members (manual delete / burn)",
 * supabase/migrations/0001_init.sql), which was written for exactly this.
 *
 * This reliably removes the server's copy. On its own it reaches only the
 * phones subscribed when the delete lands (see subscribeToChannelMessages
 * below); a phone that was offline kept its copy. So the screen also sends an
 * encrypted deletion (`deletesMessageId` in messaging/payload.ts) that waits
 * for those phones. No deletion of any kind can undo a screenshot, or reach a
 * phone that already saw the message -- the UI must not promise more.
 */
export async function deleteMessage(messageId: string): Promise<void> {
  const { error } = await supabase.from('messages').delete().eq('id', messageId);
  if (error) throw error;
}

/**
 * Notifies on messages inserted into, or deleted from, a channel. Returns an
 * unsubscribe function.
 *
 * The delete half depends on `messages` having REPLICA IDENTITY FULL
 * (supabase/migrations/0009_...): without it Postgres only puts the primary
 * key in the WAL, so the channel_id filter below has nothing to match and
 * Realtime cannot evaluate the RLS policy to decide who may receive it.
 */
/**
 * Fetches a single message, for when the realtime event arrived without it.
 */
export async function fetchMessageById(id: string): Promise<FetchedMessage | null> {
  const { data, error } = await supabase
    .from('messages')
    .select('id, ciphertext, created_at, expires_at')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return {
    id: data.id as string,
    createdAt: data.created_at as string,
    expiresAt: data.expires_at as string,
    ciphertext: data.ciphertext as string,
  };
}

export function subscribeToChannelMessages(
  channelId: string,
  onInsert: (message: FetchedMessage) => void,
  onDelete?: (messageId: string) => void,
  /**
   * Called when this subscription stops being usable -- the socket dropped,
   * the join timed out, or the server closed it. Without this the caller has
   * no way to tell a quiet conversation from a dead connection, which is
   * exactly the failure users saw: notifications kept arriving (those come
   * from the server, by a different route) while the app silently received
   * nothing.
   */
  onUnhealthy?: () => void,
): () => void {
  // Nothing to listen to for a conversation only on the phones (see fetchMessages).
  if (isLocalOnlyConversationId(channelId)) return () => {};
  const realtimeChannel: RealtimeChannel = supabase
    // Unique per subscription, not just per channel. `supabase.channel(topic)`
    // hands back the *existing* channel object for a topic already in use, and
    // calling .on() on one that has already subscribed throws
    // "cannot add postgres_changes callbacks ... after subscribe()". Since
    // removeChannel() below is asynchronous, a resubscribe (useMessageSync
    // rebuilds them whenever a conversation is added or removed) can easily
    // land while the old channel is still registered -- which is exactly how
    // this failed for channel-members-self.
    .channel(`messages-channel-${channelId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `channel_id=eq.${channelId}`,
      },
      (payload) => {
        const row = payload.new as {
          id: string;
          ciphertext?: string;
          created_at: string;
          expires_at: string;
        };

        // Realtime drops large fields rather than the whole event: past a
        // size limit, only values of 64 bytes or less survive. A voice
        // message is hundreds of kilobytes, so the notification arrives with
        // no ciphertext at all -- which looked exactly like "voice messages
        // do not arrive until you reopen the conversation", since only the
        // catch-up fetch ever saw them.
        if (!row.ciphertext) {
          fetchMessageById(row.id)
            .then((message) => {
              if (message) onInsert(message);
            })
            .catch((error) => {
              console.error('[messages] could not fetch truncated realtime row', row.id, error);
            });
          return;
        }

        onInsert({
          id: row.id,
          createdAt: row.created_at,
          expiresAt: row.expires_at,
          ciphertext: row.ciphertext,
        });
      },
    )
    .on(
      'postgres_changes',
      {
        event: 'DELETE',
        schema: 'public',
        table: 'messages',
        filter: `channel_id=eq.${channelId}`,
      },
      (payload) => {
        const row = payload.old as { id?: string };
        if (row?.id) onDelete?.(row.id);
      },
    )
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        console.warn('[messages] realtime subscription unhealthy', channelId, status);
        onUnhealthy?.();
      }
    });

  return () => {
    supabase.removeChannel(realtimeChannel);
  };
}
