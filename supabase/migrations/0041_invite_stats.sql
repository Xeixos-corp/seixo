-- Daily totals of how invites are doing: made, opened, accepted.
--
-- Why. Since invites arrived (1.17.0, 2026-11-21) people have made several and
-- almost none has been used, and nothing said where they were lost: never
-- sent, sent and never opened, or opened and never installed. Three totals a
-- day answer that.
--
-- What it tells the server that it did not know:
-- - made and accepted: nothing new. The invites table already has both, row
--   by row, until each invite is purged a day after use or expiry; this keeps
--   only the daily counts, with no account, no invite and no time of day.
-- - opened: that the invite page (xeixos-corp.github.io/c/) was opened, as a
--   count per day. The page asks the invite-opened Edge Function to add one.
--   The request carries nothing: no code, no account, no cookie. Like any
--   request it reaches the hosting logs with the opener's IP address, which
--   GitHub, which serves the page, already sees too. The privacy policy says
--   so. Anyone can call it, so the count can be inflated; it is a rough guide,
--   not a measure anything depends on.

create table public.invite_stats (
  day date primary key,
  made integer not null default 0,
  opened integer not null default 0,
  accepted integer not null default 0
);

alter table public.invite_stats enable row level security;
-- No policies: read with the service role only.

create or replace function public.count_invite_event(kind text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'utc')::date;
begin
  insert into public.invite_stats (day) values (today) on conflict (day) do nothing;
  if kind = 'made' then
    update public.invite_stats set made = made + 1 where day = today;
  elsif kind = 'opened' then
    update public.invite_stats set opened = opened + 1 where day = today;
  elsif kind = 'accepted' then
    update public.invite_stats set accepted = accepted + 1 where day = today;
  end if;
end;
$$;

revoke all on function public.count_invite_event(text) from public, anon, authenticated;
grant execute on function public.count_invite_event(text) to service_role;

create or replace function public.invites_count_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.count_invite_event('made');
  elsif tg_op = 'UPDATE' and old.used_at is null and new.used_at is not null then
    perform public.count_invite_event('accepted');
  end if;
  return new;
end;
$$;

revoke all on function public.invites_count_events() from public, anon, authenticated;

create trigger invites_count_events
  after insert or update of used_at on public.invites
  for each row execute function public.invites_count_events();
