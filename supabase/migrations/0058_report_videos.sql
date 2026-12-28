-- A reported video now travels with its report, like a photo or a recording
-- (0031).
--
-- Videos arrived with 2.2 as files with details, and a reported file sends
-- only its name. So a report of a video reached the developer as
-- "[file: video.mp4]", which leaves no way to judge it: expel on faith, or
-- dismiss without looking. Reports are the one thing standing between people
-- and abuse here, because nobody else can see what is sent.
--
-- What the server gains: a readable copy of that one video, because the
-- person who received it chose to show it, for as long as the report exists
-- (90 days), in the same private bucket. Nothing changes for who can put
-- a file there (the reporter, once, within ten minutes of the report) or who
-- can see it (the decision page, through a link that lasts ten minutes).
-- Said in the privacy policy.
--
-- The limit is the one of the attachments bucket (0057), so any video that
-- could be received can be reported. Twenty reports a day per account (0029)
-- bound what one account can store. Other files still send only their name.

update storage.buckets
   set file_size_limit = 26345472,
       allowed_mime_types = array['image/jpeg', 'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'video/mp4']
 where id = 'report-evidence';

alter table public.reports drop constraint reports_evidence_kind_check;
alter table public.reports add constraint reports_evidence_kind_check
  check (evidence_kind is null or evidence_kind in ('photo', 'voice', 'video'));
