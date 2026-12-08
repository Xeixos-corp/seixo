-- Seixo 2.0, step 6 (docs/seixo-2.0.md): calls and reports for conversations
-- that exist only on the phones (`dm-<peer>`), which have no channel on the
-- server.
--
-- 1. Ringing a closed phone.
--
-- call_push_target (0038, 0040, 0046) finds whom to ring from a channel the
-- caller is a member of. A phone-only conversation has none, so a call there
-- rang only if the app was already open. This adds a second way in, shaped
-- like the sealed door of 0047: the caller's phone, not logged in, names the
-- person and presents their access key. What the server learns is that
-- someone holding this person's key asked to ring them, which is what a
-- sealed delivery already tells it, and not who asked: the call-push
-- function takes no session on this path.
--
-- Why the key is enough: it is given only to contacts, inside encrypted
-- messages, and changes when its owner blocks someone (the app, step 6). So
-- the blocked_peers check of the channel path, which needs to know the
-- caller, is not needed here: a blocked caller no longer has a key that
-- works. `accepts_calls` is not needed either: every build with a mailbox
-- takes calls.
--
-- Counted against the person's mailbox rate (inbox_take_slot, 120 a
-- minute), so a key cannot be used to ring someone without limit.
--
-- 2. Reports.
--
-- The insert policy of 0029 requires a channel both people are members of.
-- A report from a phone-only conversation has none, so it failed. Now a
-- report may come without a channel when both accounts have a mailbox (only
-- then can such a conversation exist). The server learns nothing new from
-- it: the report names the reported account either way, and the channel it
-- no longer gets is one it cannot see anyway. The 20-a-day limit of 0029
-- still applies, and report-notify already handles a null channel.
--
-- What is given up: 0029 made sure nobody could report a stranger they had
-- never talked to. Without a channel the server cannot tell, because whether
-- two people talk is exactly what mailboxes stop it knowing. A stranger
-- could already be reported on the old path by starting a conversation
-- first, so the gain was small; the daily limit and a human reading every
-- report are what stand against misuse.

create function public.call_push_target_sealed(recipient uuid, access_key text)
returns table (token text, topic text, sandbox boolean, cancel_ok boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  key_bytes bytea;
begin
  begin
    key_bytes := decode(access_key, 'base64');
  exception when others then
    return;
  end;
  -- Nothing is returned, the same as for someone with no VoIP token, so the
  -- function cannot be used to learn whether a key is right.
  if octet_length(key_bytes) <> 16
     or not exists (
       select 1 from public.mailboxes m
        where m.owner_id = recipient
          and m.accepts_sealed
          and m.access_key_hash = sha256(key_bytes)
     ) then
    return;
  end if;

  perform public.inbox_take_slot(recipient);

  return query
    select vt.token, vt.topic, vt.sandbox, vt.cancel_ok_for is not null and vt.cancel_ok_for = vt.token
      from public.voip_tokens vt
     where vt.user_id = recipient;
end;
$$;

revoke all on function public.call_push_target_sealed(uuid, text) from public, anon, authenticated;
grant execute on function public.call_push_target_sealed(uuid, text) to service_role;

drop policy "reports are insertable by participants" on public.reports;
create policy "reports are insertable by participants"
  on public.reports for insert
  with check (
    reporter_id = auth.uid()
    and reported_user_id <> auth.uid()
    and status = 'open'
    and action_token_hash is null
    and (
      (
        channel_id is not null
        and public.is_channel_member(channel_id, auth.uid())
        and public.is_channel_member(channel_id, reported_user_id)
      )
      or (
        channel_id is null
        -- Through 0047's security-definer check: the reporter's own row
        -- policy would hide the other person's mailbox.
        and public.mailbox_accepts_sealed(auth.uid())
        and public.mailbox_accepts_sealed(reported_user_id)
      )
    )
  );
