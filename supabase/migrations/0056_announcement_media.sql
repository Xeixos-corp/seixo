-- Notices that carry a picture, a short animation or a video, shown inside
-- the Seixo conversation (app 2.2) instead of behind a button that opens the
-- browser, as the ID and panic-code videos and the Christmas page did.
--
-- Why our own storage and not the published pages those came from (GitHub).
-- A picture loads by itself when the conversation opens. From GitHub that
-- would hand a third party the IP of every person who reads the news, which
-- today happens only to whoever taps the button. From here, the server that
-- answers is the one that already served the text.
--
-- What it tells the server: that some IP loaded a public file. The files are
-- asked for without the account's session, like the text (0036), are the
-- same for everyone, and a video is only asked for when someone taps play.
-- The hosting log could count those requests; the app sends nothing else, and
-- there are still no statistics.
--
-- Who writes: nobody from the app. The bucket has no insert, update or delete
-- policy, so only the owner can put a file in it (service role), and no
-- select policy, so its contents cannot be listed.
--
-- Files are named, never linked: the columns hold only a file name in this
-- bucket and the app adds the address, so a notice cannot load anything from
-- anywhere else, even by a typing mistake. Phones may keep a file for a
-- year (cache), so a corrected file gets a new name.
--
-- Older apps do not know these columns and show the text and the button, so
-- a notice with a video can keep its button for them.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('news', 'news', true, 15728640, array['image/jpeg', 'image/png', 'image/gif', 'video/mp4'])
on conflict (id) do nothing;

alter table public.announcements
  -- 'image': shown at once (a GIF moves). 'animation': a silent video that
  -- plays by itself, over and over. 'video': plays when tapped.
  add column media_kind text check (media_kind in ('image', 'animation', 'video')),
  -- One per language: most of our videos have words in them.
  add column media_file_pt text,
  add column media_file_en text,
  add column media_file_es text,
  -- The still picture shown before the video plays.
  add column media_poster_pt text,
  add column media_poster_en text,
  add column media_poster_es text,
  -- In pixels, so the phone leaves the right space before anything loads.
  add column media_width integer check (media_width between 1 and 4096),
  add column media_height integer check (media_height between 1 and 4096),
  -- Whether a video has sound worth hearing. Without it the phone plays it
  -- muted, which leaves someone's music alone.
  add column media_has_sound boolean not null default false,
  add constraint announcements_media_names check (
    coalesce(media_file_pt, 'a') ~ '^[a-z0-9][a-z0-9._-]{0,99}$'
    and coalesce(media_file_en, 'a') ~ '^[a-z0-9][a-z0-9._-]{0,99}$'
    and coalesce(media_file_es, 'a') ~ '^[a-z0-9][a-z0-9._-]{0,99}$'
    and coalesce(media_poster_pt, 'a') ~ '^[a-z0-9][a-z0-9._-]{0,99}$'
    and coalesce(media_poster_en, 'a') ~ '^[a-z0-9][a-z0-9._-]{0,99}$'
    and coalesce(media_poster_es, 'a') ~ '^[a-z0-9][a-z0-9._-]{0,99}$'
  ),
  -- All of it or none of it, and a poster for everything that moves.
  add constraint announcements_media_complete check (
    num_nonnulls(media_kind, media_file_pt, media_file_en, media_file_es, media_width, media_height) in (0, 6)
    and num_nonnulls(media_poster_pt, media_poster_en, media_poster_es) in (0, 3)
    and (media_kind is null or media_kind = 'image' or media_poster_pt is not null)
  );
