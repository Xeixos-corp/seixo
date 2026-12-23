-- Forget when each account's session was renewed.
--
-- The auth layer keeps every refresh token it ever issued, with the exact
-- time. A phone renews its session while the app is in use, so those rows are
-- a history of when each account was active: on 2026-12-23 that was 2097 rows
-- going back to 2026-07-25, up to 475 for one account. The privacy policy
-- says the last use is kept as a day, never an hour. This table contradicted
-- it, and came with the authentication service rather than from any decision
-- made here (the same story as the IP addresses in 0019).
--
-- What has to stay, per session:
--   * the live token, or the phone loses its session. Accounts are anonymous:
--     a lost session is a lost identity (see 0019);
--   * the one just before it. If the reply to a renewal is lost on the way,
--     the phone tries again with that one, and the auth layer answers with
--     the live token.
-- Everything older only serves to detect a stolen token being replayed. Once
-- deleted, a replayed old token is refused as unknown instead of ending the
-- session: still refused, and the real phone keeps its account.
--
-- Not in a trigger on renewal: a mistake there would lock people out, and an
-- account that never comes back would never be cleaned.
--
-- The one-minute margin keeps this away from renewals still in progress.
--
-- Tested on 2026-12-23 with a throwaway account: after cleaning, renewing
-- with the live token, repeating with the previous one, and carrying on after
-- a deleted one was refused all worked.
--
-- What remains: the times of the last two renewals, and daily backups for up
-- to 7 days.
select cron.schedule(
  'forget-session-renewals',
  '* * * * *',
  $$
    delete from auth.refresh_tokens t
     where t.revoked
       and t.updated_at < now() - interval '1 minute'
       and not exists (
         select 1
           from auth.refresh_tokens c
          where c.session_id = t.session_id
            and not c.revoked
            and c.parent = t.token
       );
  $$
);
