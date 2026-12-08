-- Seixo 2.0, step 5 (docs/seixo-2.0.md, decision D9): photos and files for
-- messages that travel through mailboxes.
--
-- Until now an attachment is named after its message, and 0027 lets a
-- channel member upload it in the two minutes after that message's row
-- appears and read it while the row exists; the purge deletes, a minute on,
-- any object with no such row. A message that went into a mailbox has no
-- row in `messages`, so its picture could be neither uploaded nor read, and
-- would have been purged anyway.
--
-- Objects for mailbox messages get names of their own:
--
--     m/<expiry, Unix seconds>/<random UUID>
--
-- The phone makes the name, uploads first and sends after; the name travels
-- inside the encrypted message, beside the key. So:
--
-- - **Reading** needs only the name, and any logged-in account may read an
--   object it can name. The UUID's 122 random bits are the guard, and what
--   is read is sealed with a key that only the message carried. The server
--   no longer checks who is reading against a conversation it should not
--   know about.
-- - **Uploading** is logged in (D9): the server learns that account A
--   uploaded about this much at this time, as it does today. The uploader is
--   still forgotten on the row (0027's trigger). Refused for a restricted
--   account, and limited to 30 per account per minute, because without a
--   message to hang on, the size limit alone would not stop someone filling
--   the bucket.
-- - **Expiry** is in the name, so nothing else has to remember it: an object
--   may live at most 25 hours from its upload (a day, as for photos on the
--   old path, plus a margin for the clock on the phone), and the purge
--   removes it once that moment has passed.
--
-- Old-path objects (named after a message) are untouched: their policies
-- and their purge rule stay exactly as 0027 made them.

-- The expiry an object name carries, or null when it is not a mailbox name.
create function public.mailbox_attachment_expiry(object_name text)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select case
    when object_name ~ '^m/[0-9]{10}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then to_timestamp(split_part(object_name, '/', 2)::bigint)
  end;
$$;
grant execute on function public.mailbox_attachment_expiry(text) to authenticated, service_role;

-- Uploads per account per minute. Kept two minutes, then purged: enough to
-- count, too short to be a record of who sent pictures when.
create table public.attachment_upload_rate (
  user_id uuid not null,
  minute timestamptz not null,
  uploads integer not null default 0,
  primary key (user_id, minute)
);
alter table public.attachment_upload_rate enable row level security;
revoke all on public.attachment_upload_rate from public, anon, authenticated;

-- Called by the upload policy. Counts the attempt, then answers.
create function public.may_upload_mailbox_attachment(object_name text)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  expiry timestamptz := public.mailbox_attachment_expiry(object_name);
  this_minute timestamptz := date_trunc('minute', now());
  used integer;
begin
  if me is null or expiry is null then
    return false;
  end if;
  if expiry <= now() or expiry > now() + interval '25 hours' then
    return false;
  end if;
  if public.is_restricted(me) then
    return false;
  end if;
  insert into public.attachment_upload_rate as r (user_id, minute, uploads)
  values (me, this_minute, 1)
  on conflict (user_id, minute) do update set uploads = r.uploads + 1
  returning uploads into used;
  return used <= 30;
end;
$$;
revoke execute on function public.may_upload_mailbox_attachment(text) from public, anon;
grant execute on function public.may_upload_mailbox_attachment(text) to authenticated;

create policy "mailbox attachments are uploadable while their expiry is ahead"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'attachments'
  and name like 'm/%'
  and public.may_upload_mailbox_attachment(name)
);

create policy "mailbox attachments are readable by name until they expire"
on storage.objects for select to authenticated
using (
  bucket_id = 'attachments'
  and name like 'm/%'
  and public.mailbox_attachment_expiry(name) > now()
);

-- The purge, now knowing both kinds of name. Same secret, same function,
-- same shape as 0027; only the condition grows.
create or replace function public.claim_expired_attachments(secret text, max_count integer default 100)
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
declare
  expected text;
begin
  select decrypted_secret into expected
    from vault.decrypted_secrets
   where name = 'attachments_purge_secret';

  if expected is null or secret is distinct from expected then
    raise exception 'not authorised' using errcode = '42501';
  end if;

  return query
    select o.name
      from storage.objects o
     where o.bucket_id = 'attachments'
       and o.created_at < now() - interval '1 minute'
       and (
         case
           when o.name like 'm/%' then
             -- A malformed m/ name cannot be uploaded (the policy refuses
             -- it); coalesce treats one anyway as expired.
             coalesce(public.mailbox_attachment_expiry(o.name) < now(), true)
             or o.created_at < now() - interval '26 hours'
           else
             not exists (select 1 from public.messages m where m.id::text = o.name)
             or o.created_at < now() - interval '25 hours'
         end
       )
     order by o.created_at
     limit greatest(1, least(max_count, 1000));
end;
$$;

revoke all on function public.claim_expired_attachments(text, integer) from public, anon, authenticated;
grant execute on function public.claim_expired_attachments(text, integer) to service_role;

select cron.unschedule('purge-expired-attachments')
where exists (select 1 from cron.job where jobname = 'purge-expired-attachments');

select cron.schedule(
  'purge-expired-attachments',
  '* * * * *',
  $$
    select net.http_post(
      url := 'https://zopexbtdbqboijysmpuy.supabase.co/functions/v1/purge-attachments',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-purge-secret', (
          select decrypted_secret from vault.decrypted_secrets
           where name = 'attachments_purge_secret'
        )
      ),
      body := '{}'::jsonb
    )
    where exists (
      select 1
        from storage.objects o
       where o.bucket_id = 'attachments'
         and o.created_at < now() - interval '1 minute'
         and (
           case
             when o.name like 'm/%' then
               coalesce(public.mailbox_attachment_expiry(o.name) < now(), true)
               or o.created_at < now() - interval '26 hours'
             else
               not exists (select 1 from public.messages m where m.id::text = o.name)
               or o.created_at < now() - interval '25 hours'
           end
         )
    );
    delete from public.attachment_upload_rate where minute < now() - interval '2 minutes';
  $$
);
