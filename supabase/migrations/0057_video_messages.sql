-- Video messages (2.2): the attachments bucket grows from a little over
-- 10 MiB to a little over 25 MiB per object.
--
-- A video is re-encoded on the phone (at most a minute, 720p), cleaned of
-- where, when and with what it was filmed, sealed like any photo or file
-- (packages/signal-native/rust/src/attachment.rs) and stored under the same
-- names, policies and purge. Nothing else here changes.
--
-- Why 25 MiB. A minute at 720p comes to about 17 MB; the rest is room for
-- footage that is hard to compress. The cost is download traffic, paid once
-- per recipient. The phone refuses anything larger before sealing, and still
-- stops other files at 10 MiB. The limit is 402 units of 64 KiB: the largest
-- sealed video is 401 units plus a 37-byte header and tag, so the bucket is
-- never the thing that refuses.
--
-- What this tells the server that it did not know: only a size, rounded up to
-- 64 KiB as before. An object over 10 MiB can now only be a video, and the
-- size of any video suggests roughly how long it is. That is said in the
-- privacy policy; hiding it would mean every video costing as much as the
-- largest.

update storage.buckets
set file_size_limit = 26345472  -- 402 * 65536
where id = 'attachments';
