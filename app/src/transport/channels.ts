import { isLocalOnlyConversationId } from '../store/conversationsStore';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';

/**
 * Creates a 1:1 channel and adds both the caller and the peer as members.
 * Calls the `create_direct_channel` RPC (supabase/migrations/0003_direct_channels.sql)
 * rather than inserting into `channels`/`channel_members` directly — RLS
 * intentionally only lets a user insert their own membership row, so
 * there's no direct way to add a peer without this security-definer
 * function.
 */
export async function createDirectChannel(peerUserId: string): Promise<string> {
  const { data, error } = await supabase.rpc('create_direct_channel', { peer_id: peerUserId });
  if (error || !data) {
    throw new Error(`Could not create channel: ${error?.message ?? 'no channel id returned'}`);
  }
  return data as string;
}

/**
 * Leaves a conversation by deleting only this user's own membership row,
 * which is exactly what the RLS policy allows ("channel membership is
 * self-deletable (leave conversation)", supabase/migrations/0001_init.sql).
 *
 * Done server-side rather than just hiding the conversation locally, because
 * hiding it would be worse than useless: nothing re-adds a hidden
 * conversation when a new message arrives, so the peer would keep writing
 * into a channel this user silently never sees again. Leaving is at least
 * honest about what happened -- their messages can no longer reach this
 * user, and either side can start a fresh conversation later.
 */
export async function leaveChannel(channelId: string, selfUserId: string): Promise<void> {
  // Seixo 2.0: a conversation that lives only on the phones has no
  // membership on the server to remove. Deleting it is the local part alone.
  if (isLocalOnlyConversationId(channelId)) return;
  const { error } = await supabase
    .from('channel_members')
    .delete()
    .eq('channel_id', channelId)
    .eq('member_id', selfUserId);
  if (error) throw error;
}

/** Who else is in a channel besides the caller — used when notified of a new membership. */
export async function getOtherMember(channelId: string, selfUserId: string): Promise<string> {
  const { data, error } = await supabase
    .from('channel_members')
    .select('member_id')
    .eq('channel_id', channelId)
    .neq('member_id', selfUserId)
    .limit(1)
    .single();
  if (error || !data) {
    throw new Error(`Could not find the other member of channel ${channelId}: ${error?.message ?? 'not found'}`);
  }
  return data.member_id as string;
}

/**
 * Notifies when someone else adds the current user to a new channel (i.e.
 * the receiving side of createDirectChannel). Returns an unsubscribe
 * function.
 */
// The channel opened by the most recent call, so a later call can tear it
// down. See the comment in subscribeToMyNewMemberships for why this matters.
let currentMembershipChannel: RealtimeChannel | null = null;

export function subscribeToMyNewMemberships(
  selfUserId: string,
  onNewChannel: (channelId: string) => void,
): () => void {
  // This used to open a channel named `channel-members-self-<userId>`, which
  // is stable per user and therefore collides with itself. supabase-js hands
  // back the existing instance for a topic it already knows, and calling
  // .on() on one that has already been subscribed throws:
  //
  //   cannot add postgres_changes callbacks for realtime:channel-members-self-…
  //   after subscribe()
  //
  // That turned any transient failure into a permanent one. registerIdentity
  // clears its memo when doRegister fails so the next call can retry — but
  // the retry re-ran this function, hit the already-subscribed channel, and
  // failed for a *different* reason than the original. Every subsequent
  // attempt then failed the same way, so a one-second network blip left the
  // app unable to register until it was restarted. That is how it was found:
  // Settings showed "could not load your ID" and retrying never helped.
  //
  // Fixed by giving each subscription its own topic and tearing down the
  // previous one, so a repeat call can never collide with itself.
  if (currentMembershipChannel) {
    void supabase.removeChannel(currentMembershipChannel);
    currentMembershipChannel = null;
  }

  const realtimeChannel: RealtimeChannel = supabase
    .channel(`channel-members-self-${selfUserId}-${Date.now()}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'channel_members',
        filter: `member_id=eq.${selfUserId}`,
      },
      (payload) => {
        const channelId = (payload.new as { channel_id: string }).channel_id;
        onNewChannel(channelId);
      },
    )
    .subscribe();

  currentMembershipChannel = realtimeChannel;

  return () => {
    if (currentMembershipChannel === realtimeChannel) {
      currentMembershipChannel = null;
    }
    supabase.removeChannel(realtimeChannel);
  };
}

/**
 * Every channel this user is a member of, with the other member of each.
 *
 * The app otherwise learns about channels only from *new* membership events
 * (subscribeToMyNewMemberships below), which means a conversation that goes
 * missing locally can never come back: the membership row on the server is
 * already there, so no event will ever fire for it again. That happened for
 * real -- blocking someone used to delete the conversation locally, and
 * unblocking had nothing to restore.
 *
 * Called once per launch as a reconciliation pass. It cannot resurrect a
 * conversation the user deleted on purpose: "delete conversation" removes the
 * membership row itself (leaveChannel above), so the server genuinely no
 * longer lists it.
 */
export async function fetchMyChannels(
  selfUserId: string,
): Promise<{ channelId: string; peerUserId: string }[]> {
  const { data: mine, error: mineError } = await supabase
    .from('channel_members')
    .select('channel_id')
    .eq('member_id', selfUserId);
  if (mineError) throw new Error(mineError.message);

  const channelIds = (mine ?? []).map((row) => row.channel_id as string);
  if (channelIds.length === 0) return [];

  const { data: peers, error: peersError } = await supabase
    .from('channel_members')
    .select('channel_id, member_id')
    .in('channel_id', channelIds)
    .neq('member_id', selfUserId);
  if (peersError) throw new Error(peersError.message);

  // A channel whose other member has left (or deleted their account) has no
  // peer row, and is skipped rather than shown as a conversation with nobody.
  return (peers ?? []).map((row) => ({
    channelId: row.channel_id as string,
    peerUserId: row.member_id as string,
  }));
}

/** Creates a group. The caller becomes its owner and only member. */
export async function createGroupChannel(): Promise<string> {
  const { data, error } = await supabase.rpc('create_group_channel');
  if (error) throw new Error(error.message);
  return data as string;
}

/**
 * Adds someone to a group. Owner only, enforced server-side -- the client
 * check that hides the button is convenience, not security.
 */
export async function addGroupMember(channelId: string, peerUserId: string): Promise<void> {
  const { error } = await supabase.rpc('add_group_member', {
    channel_id: channelId,
    peer_id: peerUserId,
  });
  if (error) throw new Error(error.message);
}

export async function removeGroupMember(channelId: string, peerUserId: string): Promise<void> {
  const { error } = await supabase.rpc('remove_group_member', {
    channel_id: channelId,
    peer_id: peerUserId,
  });
  if (error) throw new Error(error.message);
}

/** Everyone in a channel, including the caller. */
export async function fetchChannelMembers(channelId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('channel_members')
    .select('member_id')
    .eq('channel_id', channelId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => row.member_id as string);
}

/**
 * What kind of channel this is, and who owns it, straight from the server.
 *
 * Exists because guessing from the number of members is wrong for the one
 * case that matters: a group of two people looks exactly like a
 * conversation between two people, and is not one.
 */
export async function fetchChannelKind(
  channelId: string,
): Promise<{ kind: 'direct' | 'group'; ownerId: string | null } | null> {
  const { data, error } = await supabase
    .from('channels')
    .select('kind, owner_id')
    .eq('id', channelId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return { kind: data.kind as 'direct' | 'group', ownerId: (data.owner_id as string | null) ?? null };
}

export type ServerChannel = {
  channelId: string;
  kind: 'direct' | 'group';
  ownerId: string | null;
  memberIds: string[];
  /** Whether this user silenced notifications for it. */
  muted: boolean;
};

/**
 * Silences (or unsilences) notifications for one conversation, for this user
 * only.
 *
 * Necessarily server-side: the push payload deliberately carries no channel
 * id, so a notification cannot be matched to a conversation once it reaches
 * the phone, and iOS gives an extension no way to drop one. The only way not
 * to be notified is for the notification not to be sent. See
 * supabase/migrations/0023_mute_conversations.sql for what that tells the
 * server and why it is acceptable.
 */
export async function setChannelMuted(channelId: string, muted: boolean): Promise<void> {
  // No server row to hold the flag. Muted on this phone only for now:
  // notifications from a mailbox cannot be told apart by sender on the
  // server, and asking the contact to send silently is step 6 (D6).
  if (isLocalOnlyConversationId(channelId)) return;
  const { error } = await supabase.rpc('set_channel_muted', {
    channel_id: channelId,
    muted,
  });
  if (error) throw new Error(error.message);
}

/**
 * Every channel this user belongs to, with its kind and full membership.
 *
 * Replaces the direct-only version: a group has no single "other member", and
 * reconciliation has to be able to bring back a group as readily as a
 * one-to-one conversation.
 */
export async function fetchMyChannelsDetailed(selfUserId: string): Promise<ServerChannel[]> {
  const { data: mine, error: mineError } = await supabase
    .from('channel_members')
    .select('channel_id, muted')
    .eq('member_id', selfUserId);
  if (mineError) throw new Error(mineError.message);

  const channelIds = (mine ?? []).map((row) => row.channel_id as string);
  if (channelIds.length === 0) return [];

  // Muting lives on the server because that is where the notification is
  // sent from, so this is the authoritative copy: a phone restored from a
  // recovery backup has no local record of it.
  const mutedChannelIds = new Set(
    (mine ?? []).filter((row) => row.muted === true).map((row) => row.channel_id as string),
  );

  const { data: channels, error: channelsError } = await supabase
    .from('channels')
    .select('id, kind, owner_id')
    .in('id', channelIds);
  if (channelsError) throw new Error(channelsError.message);

  const { data: members, error: membersError } = await supabase
    .from('channel_members')
    .select('channel_id, member_id')
    .in('channel_id', channelIds);
  if (membersError) throw new Error(membersError.message);

  const byChannel = new Map<string, string[]>();
  for (const row of members ?? []) {
    const id = row.channel_id as string;
    byChannel.set(id, [...(byChannel.get(id) ?? []), row.member_id as string]);
  }

  return (channels ?? []).map((row) => ({
    channelId: row.id as string,
    kind: (row.kind as 'direct' | 'group') ?? 'direct',
    ownerId: (row.owner_id as string | null) ?? null,
    memberIds: byChannel.get(row.id as string) ?? [],
    muted: mutedChannelIds.has(row.id as string),
  }));
}

/**
 * Ends a group for everyone. Owner only, enforced server-side.
 *
 * Deleting the channel cascades to its members and messages, so nothing of it
 * survives on the server. It does not reach into anyone's phone: messages
 * already delivered are decrypted and stored on each member's device until
 * their own timer expires them.
 */
export async function deleteGroupChannel(channelId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_group_channel', { channel_id: channelId });
  if (error) throw new Error(error.message);
}
