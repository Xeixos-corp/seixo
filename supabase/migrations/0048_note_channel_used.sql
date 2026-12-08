-- Seixo 2.0, step 5 (docs/seixo-2.0.md): keeping channels whose traffic has
-- moved to mailboxes.
--
-- Once every member of a conversation runs 2.0, its messages go into each
-- member's mailbox and the old channel gets no new rows. The purge from 0026
-- deletes channels older than a week that never had a row (`ever_used`
-- false), and the trigger that sets that bit fires only on a message row. So
-- a group created after 2.0 whose members are all on 2.0 would be deleted
-- after seven days, and its member list with it: membership still lives in
-- `channel_members` until release B moves it onto the phones.
--
-- The app calls this once per launch for a channel it sends to through
-- mailboxes. What it tells the server: that this member's channel is in use,
-- which the message row it replaces told the server on every message, along
-- with who sent it and when. It records no time and no sender: it sets the
-- same single bit 0026 introduced, once, and then does nothing.
--
-- Only a member can mark a channel, so it reveals nothing about channels the
-- caller is not in, and returns nothing either way.
create function public.note_channel_used(channel uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.channels c
     set ever_used = true
   where c.id = channel
     and not c.ever_used
     and public.is_channel_member(c.id, auth.uid());
end;
$$;
revoke execute on function public.note_channel_used(uuid) from public, anon;
grant execute on function public.note_channel_used(uuid) to authenticated;
