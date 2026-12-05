-- An iPhone kept ringing after the caller gave up (Bruno, 2026-12-05: Huawei
-- calling a locked iPhone with Seixo 1.21.0). The caller's encrypted "end"
-- is only read if the app gets to run, and a locked iPhone woken by a VoIP
-- push may not. Android already gets a second push for this (0042, call-push
-- `cancel`); 1.22.0 gives the iPhone one too.
--
-- But an iPhone app older than 1.22.0 would take that second VoIP push for a
-- new call and ring again. So the server sends it only to a phone whose app
-- has said it understands it, and that statement is tied to the very token
-- it was made for: `cancel_ok_for` holds the token of the app that said so.
-- If the same account later registers from an older app, its token differs
-- and the push is not sent. A plain boolean would survive that change of
-- phone and ring the old app.
--
-- What the server learns: that this account's current phone runs a version
-- that understands the push. Nothing it could not already tell from the
-- app's requests, which name the app's build.

alter table public.voip_tokens add column cancel_ok_for text;
alter table public.voip_tokens add constraint voip_tokens_cancel_ok_for_check
  check (cancel_ok_for is null or cancel_ok_for ~ '^[0-9a-f]{32,200}$');

-- The return type grows a column, so the function is replaced whole.
drop function public.call_push_target(uuid, uuid);
create function public.call_push_target(caller uuid, channel uuid)
returns table (token text, topic text, sandbox boolean, cancel_ok boolean)
language sql
stable
security definer
set search_path = public
as $$
  select vt.token, vt.topic, vt.sandbox, vt.cancel_ok_for is not null and vt.cancel_ok_for = vt.token
    from public.channel_members me
    join public.channel_members other
      on other.channel_id = me.channel_id
     and other.member_id <> me.member_id
    join public.voip_tokens vt on vt.user_id = other.member_id
   where me.channel_id = channel
     and me.member_id = caller
     and other.accepts_calls
     and (select count(*) from public.channel_members c where c.channel_id = channel) = 2
     and not exists (
       select 1 from public.blocked_peers b
        where (b.owner_id = other.member_id and b.blocked_user_id = caller)
           or (b.owner_id = caller and b.blocked_user_id = other.member_id)
     );
$$;

revoke all on function public.call_push_target(uuid, uuid) from public, anon, authenticated;
grant execute on function public.call_push_target(uuid, uuid) to service_role;
