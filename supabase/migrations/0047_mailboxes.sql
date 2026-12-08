-- Seixo 2.0, step 3 (docs/seixo-2.0.md, section 4): a mailbox per account,
-- alongside the existing conversations. Purely additive: nothing here
-- changes or reads `channels`, `channel_members` or `messages`, and no app
-- in the stores uses any of it yet. Old apps keep working exactly as before.
--
-- The shape: a message is addressed to one account's mailbox, and holds no
-- sender and no conversation. It goes in through one of two doors:
--
--   deliver_sealed     -- no login at all. The sender is sealed inside the
--                         envelope, which only the recipient can open, and
--                         the server checks only that the caller knows the
--                         recipient's access key (handed out inside
--                         encrypted messages, decision D2).
--   deliver_identified -- logged in, for a first contact who has no access
--                         key yet (D3). The server sees the sender here, as it
--                         does for every message today, and keeps it nowhere.
--
-- What this tells the server that it could not already work out:
--   * Who receives each message, when, and how big it is. It knows that
--     today through the conversation. Unavoidable: it must deliver and wake
--     the right phone.
--   * Which accounts run 2.0 (`mailboxes.accepts_sealed`). The app's own
--     requests already name its build, so nothing new.
--   * A per-minute delivery count per mailbox, kept for at most two minutes,
--     for the flood limit (D8).
-- And it stops knowing, for sealed deliveries: who sent each message, and
-- who talks to whom. The IP address of a sealed delivery still reaches the
-- hosting logs; see section 2 of the document for what that does and does
-- not allow.

-- ---------------------------------------------------------------------------
-- Mailboxes: one per account, created by its own app.
-- ---------------------------------------------------------------------------

create table public.mailboxes (
  owner_id uuid primary key references public.identities(user_id) on delete cascade,
  -- SHA-256 of the account's current access key. The key itself is only
  -- ever seen in passing, when a sealed delivery presents it.
  access_key_hash bytea not null check (octet_length(access_key_hash) = 32),
  accepts_sealed boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.mailboxes enable row level security;

-- Only the owner reads or writes its own row. Nobody else ever needs the
-- hash; others ask `mailbox_accepts_sealed` below, which says yes or no.
create policy "own mailbox is readable"
  on public.mailboxes for select to authenticated
  using (owner_id = auth.uid());
create policy "own mailbox is creatable"
  on public.mailboxes for insert to authenticated
  with check (owner_id = auth.uid());
-- Updated to rotate the key: after blocking someone (D5), the app makes a
-- new key and sends it to everyone else.
create policy "own mailbox is updatable"
  on public.mailboxes for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

revoke all on public.mailboxes from anon;

-- Whether to use the new path with this person at all (section 10, the
-- transition): an account with no mailbox runs an old app and is reached
-- through the old conversation.
create function public.mailbox_accepts_sealed(peer uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select accepts_sealed from public.mailboxes where owner_id = peer), false);
$$;
revoke execute on function public.mailbox_accepts_sealed(uuid) from public, anon;
grant execute on function public.mailbox_accepts_sealed(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The inbox: what waits for each mailbox.
-- ---------------------------------------------------------------------------

create table public.inbox (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.mailboxes(owner_id) on delete cascade,
  -- Sealed or identified ciphertext, base64. 2 000 000 characters is about
  -- 1.5 MB of bytes: room for the longest voice message apps send inline
  -- today. Voice moves to the attachment path in 2.0 (D7), after which
  -- this can shrink.
  envelope text not null check (char_length(envelope) between 1 and 2000000),
  -- Which door it came through. The recipient's app treats an identified
  -- delivery as a possible stranger.
  sealed boolean not null,
  -- No notification. What muting becomes (D6): the members of a muted
  -- conversation are asked to send silently.
  silent boolean not null default false,
  -- Set by the database, never by the sender: the recipient judges the
  -- sender's certificate at this moment (docs/seixo-2.0.md, 3.3).
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index inbox_recipient_created on public.inbox (recipient_id, created_at);
create index inbox_expires on public.inbox (expires_at);

alter table public.inbox enable row level security;

-- The recipient reads its own, and deletes each row once its phone has it
-- (D4: nothing stays on the server after delivery).
create policy "own inbox is readable"
  on public.inbox for select to authenticated
  using (recipient_id = auth.uid());
create policy "own inbox is deletable"
  on public.inbox for delete to authenticated
  using (recipient_id = auth.uid());

-- No insert or update policy, and no grants for them either: every row comes
-- through the two functions below.
revoke all on public.inbox from anon;
revoke insert, update, truncate, references, trigger on public.inbox from authenticated;

-- ---------------------------------------------------------------------------
-- Flood limit (D8): at most 120 deliveries per mailbox per minute, whoever
-- sends them. Only the current minute is kept.
-- ---------------------------------------------------------------------------

create table public.inbox_rate (
  recipient_id uuid not null,
  minute timestamptz not null,
  deliveries integer not null,
  primary key (recipient_id, minute)
);
alter table public.inbox_rate enable row level security;
-- No policies: only the functions below touch it.
revoke all on public.inbox_rate from anon, authenticated;

create function public.inbox_take_slot(recipient uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  this_minute timestamptz := date_trunc('minute', now());
  used integer;
begin
  insert into public.inbox_rate as r (recipient_id, minute, deliveries)
  values (recipient, this_minute, 1)
  on conflict (recipient_id, minute) do update set deliveries = r.deliveries + 1
  returning deliveries into used;

  if used > 120 then
    raise exception 'mailbox_busy' using errcode = '54000';
  end if;
end;
$$;
revoke execute on function public.inbox_take_slot(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The two doors.
-- ---------------------------------------------------------------------------

-- Common checks and the insert itself. Not callable from outside.
create function public.inbox_put(
  recipient uuid,
  envelope text,
  is_sealed boolean,
  expires_at timestamptz,
  silent boolean
)
returns table (id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.mailboxes m where m.owner_id = recipient) then
    raise exception 'no_mailbox' using errcode = 'P0002';
  end if;
  -- The longest timer the app offers is a week; a day of slack for clocks.
  if expires_at <= now() or expires_at > now() + interval '8 days' then
    raise exception 'bad_expiry' using errcode = '22023';
  end if;

  perform public.inbox_take_slot(recipient);

  return query
    insert into public.inbox as i (recipient_id, envelope, sealed, expires_at, silent)
    values (recipient, envelope, is_sealed, expires_at, coalesce(silent, false))
    returning i.id, i.created_at;
end;
$$;
revoke execute on function public.inbox_put(uuid, text, boolean, timestamptz, boolean) from public, anon, authenticated;

-- Sealed: no login, the access key instead.
--
-- Refuses a caller who IS logged in. The app must send sealed messages
-- through a client that carries no session; if a bug ever sent the login
-- along, the server would learn the sender of every sealed message without
-- anyone noticing. Refusing makes that bug loud instead of silent.
create function public.deliver_sealed(
  recipient uuid,
  access_key text,
  envelope text,
  expires_at timestamptz,
  silent boolean default false
)
returns table (id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  key_bytes bytea;
begin
  if auth.uid() is not null then
    raise exception 'sealed_delivery_must_not_be_logged_in' using errcode = '42501';
  end if;

  begin
    key_bytes := decode(access_key, 'base64');
  exception when others then
    raise exception 'bad_access_key' using errcode = '42501';
  end;

  -- The same answer for "no such mailbox" and "wrong key", so the door
  -- cannot be used to find out which accounts exist or run 2.0.
  if octet_length(key_bytes) <> 16
     or not exists (
       select 1 from public.mailboxes m
        where m.owner_id = recipient
          and m.accepts_sealed
          and m.access_key_hash = sha256(key_bytes)
     ) then
    raise exception 'bad_access_key' using errcode = '42501';
  end if;

  return query select * from public.inbox_put(recipient, envelope, true, expires_at, silent);
end;
$$;
revoke execute on function public.deliver_sealed(uuid, text, text, timestamptz, boolean) from public;
grant execute on function public.deliver_sealed(uuid, text, text, timestamptz, boolean) to anon;

-- Identified: logged in, for someone who has no access key yet.
create function public.deliver_identified(
  recipient uuid,
  envelope text,
  expires_at timestamptz,
  silent boolean default false
)
returns table (id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_logged_in' using errcode = '42501';
  end if;
  -- As refuse_restricted_sender does for messages today. A suspended
  -- account is also refused new sender certificates, so within a day
  -- (D1) it can send nothing at all.
  if public.is_restricted(auth.uid()) then
    raise exception 'account_restricted' using errcode = '42501';
  end if;
  if recipient = auth.uid() then
    raise exception 'not_to_self' using errcode = '22023';
  end if;

  return query select * from public.inbox_put(recipient, envelope, false, expires_at, silent);
end;
$$;
revoke execute on function public.deliver_identified(uuid, text, timestamptz, boolean) from public, anon;
grant execute on function public.deliver_identified(uuid, text, timestamptz, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Notification: to the mailbox owner only.
--
-- There is no sender to leave out, so no notification of one's own message
-- can ever happen, and no block list to consult (D5: the phone discards).
-- The payload is the same generic text as today; content never leaves the
-- phone.
-- ---------------------------------------------------------------------------

create function public.notify_inbox_owner()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  payload jsonb;
begin
  if new.silent then
    return new;
  end if;

  select jsonb_build_object(
           'to', pt.token,
           'title', pt.notification_title,
           'body', pt.notification_body,
           'sound', coalesce(pt.notification_sound, 'default'),
           'mutableContent', true
         )
    into payload
    from public.push_tokens pt
   where pt.user_id = new.recipient_id;

  if payload is null then
    return new;
  end if;

  perform net.http_post(
    url := 'https://exp.host/--/api/v2/push/send',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_array(payload)
  );
  return new;
end;
$$;

create trigger inbox_notify_owner
  after insert on public.inbox
  for each row execute function public.notify_inbox_owner();

-- Realtime: each phone listens to its own inbox (filtered by recipient_id,
-- and the select policy above keeps everyone else's out).
alter publication supabase_realtime add table public.inbox;

-- ---------------------------------------------------------------------------
-- Clean-up: rows nobody fetched, and old rate counters.
-- ---------------------------------------------------------------------------

select cron.schedule(
  'purge-expired-inbox',
  '* * * * *',
  $$
    delete from public.inbox where expires_at < now();
    delete from public.inbox_rate where minute < now() - interval '2 minutes';
  $$
);
