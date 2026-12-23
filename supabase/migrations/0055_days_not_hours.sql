-- Keep the day, not the hour, wherever the hour serves nothing.
--
-- Several rows live as long as the account and carried the exact moment they
-- were written: when the account was made, when the mailbox or call token was
-- last refreshed, when somebody was blocked, when a phone published new
-- prekeys. None of it is content, but together it says when a person was
-- using their phone. Nothing in the app or the functions reads the hour
-- (checked 2026-12-23), and the app shows these as days already.
--
-- NOT touched, because there the time does a job: messages, inbox,
-- attachments and invites (they expire at a moment), reports and moderation
-- (limits and evidence), and the last two session renewals (0054).

-- Noon UTC rather than midnight: shown as a day on a phone, midnight UTC is
-- the day before for everyone west of Greenwich.
create function public.keep_day_of_created_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_at := date_trunc('day', new.created_at, 'UTC') + interval '12 hours';
  return new;
end;
$$;

create function public.keep_day_of_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := date_trunc('day', new.updated_at, 'UTC') + interval '12 hours';
  return new;
end;
$$;

revoke all on function public.keep_day_of_created_at() from public, anon, authenticated;
revoke all on function public.keep_day_of_updated_at() from public, anon, authenticated;

create trigger identities_keep_day before insert or update on public.identities
  for each row execute function public.keep_day_of_created_at();
create trigger signed_prekeys_keep_day before insert or update on public.signed_prekeys
  for each row execute function public.keep_day_of_created_at();
create trigger one_time_prekeys_keep_day before insert or update on public.one_time_prekeys
  for each row execute function public.keep_day_of_created_at();
create trigger blocked_peers_keep_day before insert or update on public.blocked_peers
  for each row execute function public.keep_day_of_created_at();
create trigger mailboxes_keep_day before insert or update on public.mailboxes
  for each row execute function public.keep_day_of_updated_at();
create trigger voip_tokens_keep_day before insert or update on public.voip_tokens
  for each row execute function public.keep_day_of_updated_at();

-- Rows already there: an update that changes nothing else runs the triggers.
update public.identities set created_at = created_at;
update public.signed_prekeys set created_at = created_at;
update public.one_time_prekeys set created_at = created_at;
update public.blocked_peers set created_at = created_at;
update public.mailboxes set updated_at = updated_at;
update public.voip_tokens set updated_at = updated_at;

-- The authentication service writes its own times. No triggers there (a
-- mistake would lock people out, see 0054): a job rounds them down every
-- minute. Midnight, so that nothing is ever dated in the future for a
-- service that may compare it with now. Sessions here have no time limit or
-- inactivity limit, which is what those columns would be compared for.
select cron.schedule(
  'auth-days-not-hours',
  '* * * * *',
  $$
    update auth.users set
           created_at = date_trunc('day', created_at, 'UTC'),
           updated_at = date_trunc('day', updated_at, 'UTC'),
           last_sign_in_at = date_trunc('day', last_sign_in_at, 'UTC'),
           email_confirmed_at = date_trunc('day', email_confirmed_at, 'UTC')
     where created_at <> date_trunc('day', created_at, 'UTC')
        or updated_at <> date_trunc('day', updated_at, 'UTC')
        or last_sign_in_at <> date_trunc('day', last_sign_in_at, 'UTC')
        or email_confirmed_at <> date_trunc('day', email_confirmed_at, 'UTC');

    update auth.sessions set
           created_at = date_trunc('day', created_at, 'UTC'),
           updated_at = date_trunc('day', updated_at, 'UTC'),
           refreshed_at = date_trunc('day', refreshed_at)
     where created_at <> date_trunc('day', created_at, 'UTC')
        or updated_at <> date_trunc('day', updated_at, 'UTC')
        or refreshed_at <> date_trunc('day', refreshed_at);

    update auth.identities set
           created_at = date_trunc('day', created_at, 'UTC'),
           updated_at = date_trunc('day', updated_at, 'UTC'),
           last_sign_in_at = date_trunc('day', last_sign_in_at, 'UTC')
     where created_at <> date_trunc('day', created_at, 'UTC')
        or updated_at <> date_trunc('day', updated_at, 'UTC')
        or last_sign_in_at <> date_trunc('day', last_sign_in_at, 'UTC');
  $$
);
