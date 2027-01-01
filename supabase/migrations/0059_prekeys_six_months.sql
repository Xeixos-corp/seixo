-- Keep unclaimed one-time prekeys for six months instead of 30 days.
--
-- A phone only tops up its pool when the app is opened. With the 30 days of
-- 0002, someone who had not opened Seixo for a month had none left, and
-- nobody could start a conversation with them: seen on 2026-12-31, three
-- tries in a row refused because the other person's pool was empty. The
-- private halves stay on the phone until used, so an old prekey is as good as
-- a new one.
--
-- Six months because that is when purge-abandoned-accounts (0016) removes the
-- account, and its prekeys with it: this job stays as the net it was.
--
-- What it tells the server: nothing new. These are public keys, and the day
-- they were published (0055 keeps only the day) is already known from the
-- signed prekey and from identities.last_active_on.
--
-- The privacy policy states this period and changes on the same day.
-- cron.schedule replaces the job of the same name.
select cron.schedule(
  'purge-stale-unclaimed-prekeys',
  '0 * * * *',
  $$ delete from public.one_time_prekeys where created_at < now() - interval '6 months'; $$
);
