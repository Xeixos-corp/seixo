-- pg_cron keeps one row in cron.job_run_details for every run of every job,
-- forever. Four jobs run every minute (scrub-session-ips, purge-expired-
-- messages, purge-expired-attachments, demo-account-retry), so the table
-- grew to 276 MB of a 296 MB database (found 2026-12-03), more than half the
-- free plan's 500 MB, while the people's data was under 10 MB.
--
-- The history says only that a job ran, when, and whether it failed. Nothing
-- in it is about a person. One day of it is enough to see that the jobs run
-- and to read a failure from yesterday; older rows are only weight.
--
-- Nothing here touches the app, its data or what the server learns about
-- anyone: no build, no change to the privacy policy.

-- The backlog, at once. Truncate rather than delete: it gives the space back
-- to the database immediately, where a delete would only mark it reusable.
truncate table cron.job_run_details;

-- From now on, once a day, everything older than a day.
select cron.schedule(
  'purge-cron-history',
  '43 4 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '1 day'$$
);
