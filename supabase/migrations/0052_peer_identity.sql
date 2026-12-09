-- Seixo 2.0: starting a conversation that lives only on the phones.
--
-- To start a Signal session the app needs the other person's identity key
-- and registration id. It read them from `identities`, whose select policy
-- (0001) admits only the account itself and people it shares a channel
-- with. On the old path that always held: create_direct_channel (0003,
-- 0013) made the channel first, then the app read the key. A conversation
-- between two 2.0 apps makes no channel, on purpose (docs/seixo-2.0.md), so
-- two people who had never shared one could not start talking at all:
-- "Could not find identity", found on 2026-12-09 starting a conversation
-- from the iPhone with the Huawei's new test account. The two-phone tests
-- of step 5 had missed it because those phones already shared a channel.
--
-- This returns those two fields, and nothing else of the row, to any
-- logged-in account that names the person.
--
-- What it tells the server, and anyone, that was not already told:
--   * Nothing new to a caller. Any logged-in account could already get the
--     same key for any id by calling create_direct_channel and then reading
--     the row as a channel peer; signed and one-time prekeys are already
--     readable by any logged-in account (0001). The rest of the row
--     (created_at, last_active_on, the display name ciphertext) stays behind
--     the old policy.
--   * To the server: that this account asked for that person's key, at that
--     moment. The first message that follows goes identified anyway (it has
--     no access key yet), and on the old path the channel said far more, for
--     longer. Nothing is written; the request is in the hosting logs like
--     any other.
--
-- Refused, with the same empty answer as an id that does not exist:
--   * a caller who is suspended or expelled (as create_direct_channel's
--     membership trigger refuses them, 0029);
--   * a person who is expelled (their mailbox is closed, 0051);
--   * a pair where either has blocked the other, as create_direct_channel
--     refuses it, but without saying so: a block is not announced to the
--     person blocked. (blocked_peers is still written in release A.)

create function public.peer_identity(peer uuid)
returns table (identity_public_key text, registration_id integer)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or peer = auth.uid() or public.is_restricted(auth.uid()) then
    return;
  end if;
  if exists (
    select 1 from public.account_restrictions r
     where r.user_id = peer and r.state = 'banned'
  ) then
    return;
  end if;
  if exists (
    select 1 from public.blocked_peers b
     where (b.owner_id = auth.uid() and b.blocked_user_id = peer)
        or (b.owner_id = peer and b.blocked_user_id = auth.uid())
  ) then
    return;
  end if;

  return query
    select i.identity_public_key, i.registration_id
      from public.identities i
     where i.user_id = peer;
end;
$$;

revoke all on function public.peer_identity(uuid) from public, anon;
grant execute on function public.peer_identity(uuid) to authenticated;
