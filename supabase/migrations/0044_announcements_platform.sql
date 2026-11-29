-- Announcements for one platform only, and up to a version: what lets the
-- Android app say "a new version is out" (Android installs from an APK, with
-- no store to update it).
--
-- platform: 'ios' or 'android', or null for both. max_app_version: only
-- phones on this version or earlier see it, so "update to 1.21.0" stops
-- showing once the phone has 1.21.0.
--
-- Older apps do not know these columns and would show an Android-only notice
-- on an iPhone. So an Android-only notice is also given a min_app_version of
-- at least 1.20.0, the first version that reads them: every phone older than
-- that skips it on the version alone.
--
-- What it tells the server: nothing. The same rows are read by every phone,
-- with the anon key, as in 0036; each phone decides for itself which apply.

alter table public.announcements
  add column platform text check (platform in ('ios', 'android')),
  add column max_app_version text;
