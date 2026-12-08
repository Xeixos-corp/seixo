-- Seixo 2.0: expelling an account closes its mailbox.
--
-- Expelling (moderate_report 'ban', 0029 and 0032) takes the account out of
-- every conversation on the server, so on the old path nothing more reaches
-- it. A mailbox is not a conversation, and the ban did not touch it: the
-- account's contacts could still deliver to it, and it could still collect
-- what they sent. This closes it at the moment of the ban, which is what the
-- old path already did through memberships.
--
-- Done with triggers on `account_restrictions` rather than by rewriting
-- moderate_report, so every way an account becomes banned closes the
-- mailbox, and the function the moderation page calls stays as reviewed.
--
-- What closing means:
--   * Whatever waits in its inbox is deleted. Those messages were sent to it
--     before the ban; nobody else can read them, and it should not either.
--   * `accepts_sealed` is set to false, so deliver_sealed and
--     call_push_target_sealed (0050) refuse, with the same answer as a wrong
--     key. Other phones see an account with no mailbox, as for an old app.
--   * The app upserts its mailbox when it starts (app/src/transport/mailbox.ts,
--     `accepts_sealed: true`), so a trigger on `mailboxes` keeps it false for
--     a banned owner. Forced rather than refused: an error there would only
--     make the banned app fail somewhere new, and it already explains the
--     restriction on its own.
--   * Identified deliveries to it are refused too, with the same error as an
--     account that has no mailbox (`no_mailbox`), so a sender learns nothing
--     it could not learn from any account without one.
--   * Its call token goes, as its push token already does in the ban.
--
-- What this does not do, and cannot: stop the banned account sending sealed
-- messages to people whose access keys it holds, until its current sender
-- certificate runs out (at most 24 hours; sender-certificate refuses it a new
-- one). A sealed delivery does not say who sent it, which is the point of
-- 2.0, so the server cannot pick those out. Anyone who blocked it already
-- changed their key. The terms of use say this.
--
-- A suspension (three reports, awaiting review) does not close the mailbox:
-- it is temporary, and lifting it should leave nothing to repair.
--
-- Nothing new is stored: this only removes and refuses.

create function public.close_mailbox_of_banned()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.state = 'banned' then
    delete from public.inbox where recipient_id = new.user_id;
    update public.mailboxes set accepts_sealed = false, updated_at = now()
     where owner_id = new.user_id and accepts_sealed;
    delete from public.voip_tokens where user_id = new.user_id;
  end if;
  return new;
end;
$$;
revoke all on function public.close_mailbox_of_banned() from public, anon, authenticated;

create trigger account_restrictions_close_mailbox
  after insert or update of state on public.account_restrictions
  for each row execute function public.close_mailbox_of_banned();

create function public.keep_banned_mailbox_closed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.account_restrictions r
     where r.user_id = new.owner_id and r.state = 'banned'
  ) then
    new.accepts_sealed := false;
  end if;
  return new;
end;
$$;
revoke all on function public.keep_banned_mailbox_closed() from public, anon, authenticated;

create trigger mailboxes_keep_banned_closed
  before insert or update on public.mailboxes
  for each row execute function public.keep_banned_mailbox_closed();

create function public.refuse_delivery_to_banned()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.account_restrictions r
     where r.user_id = new.recipient_id and r.state = 'banned'
  ) then
    raise exception 'no_mailbox' using errcode = 'P0002';
  end if;
  return new;
end;
$$;
revoke all on function public.refuse_delivery_to_banned() from public, anon, authenticated;

create trigger inbox_refuse_banned_recipient
  before insert on public.inbox
  for each row execute function public.refuse_delivery_to_banned();

-- Accounts banned before this migration: closed the same way.
delete from public.inbox i
 using public.account_restrictions r
 where r.user_id = i.recipient_id and r.state = 'banned';
update public.mailboxes m set accepts_sealed = false, updated_at = now()
  from public.account_restrictions r
 where r.user_id = m.owner_id and r.state = 'banned' and m.accepts_sealed;
delete from public.voip_tokens v
 using public.account_restrictions r
 where r.user_id = v.user_id and r.state = 'banned';
