-- The Pioneiro badge (2.1.0): a small stone beside the name of the people
-- Bruno thanks for bringing others to Seixo.
--
-- Who has it is decided only by Bruno, on his own PC: a small program
-- (tools/pioneiros.mjs) keeps a list, signs it with a key that lives only
-- in his password manager, and hands it to the publish-pioneers Edge
-- Function, which checks that signature before storing it here. Every app
-- downloads this one row, checks the signature itself against the public
-- key it ships with, and shows the stone beside any id whose hash is in it.
-- So there is no hidden "give a badge" function in the app (App Store
-- guideline 2.3.1 was the worry), and the server cannot add anyone: a list
-- it altered would fail the check on every phone. `version` only ever goes
-- up, and the apps refuse a lower one, so an old list cannot be put back to
-- restore a badge that was taken away.
--
-- What it tells the server, and anyone, that was not already told:
--   * The list holds SHA-256 hashes of account ids, not ids. To the public
--     it says how many pioneers there are and nothing about who.
--   * To whoever holds this database: who they are. All the ids are here,
--     so hashing each one and comparing finds them. Said plainly to Bruno
--     on 2026-12-11; he chose them, and the server is his. A list kept
--     anywhere else would leak the same to the same people.
--   * That an app read it: every app reads the same row, so the read says
--     nothing about the reader beyond what any request already does.
--
-- One row, readable by any logged-in account (every app signs in
-- anonymously at start-up). No insert or update policy: only the Edge
-- Function writes, with the service role, after checking the signature.

create table public.pioneer_list (
  id smallint primary key default 1 check (id = 1),
  version bigint not null check (version > 0),
  -- The exact signed text (JSON); kept as text so the bytes the apps check
  -- are the bytes that were signed.
  list text not null check (length(list) <= 65536),
  -- Ed25519 over the UTF-8 bytes of `list`, base64.
  signature text not null check (length(signature) <= 128),
  updated_at timestamptz not null default now()
);

alter table public.pioneer_list enable row level security;

create policy "pioneer list readable by logged-in accounts"
  on public.pioneer_list for select
  to authenticated
  using (true);

grant select on public.pioneer_list to authenticated;
revoke insert, update, delete on public.pioneer_list from anon, authenticated;
