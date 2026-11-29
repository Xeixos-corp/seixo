-- Fixes 0042's check on Android call tokens.
--
-- 0042 limited an FCM token's length with a regular expression repetition,
-- {100,400}. PostgreSQL's regular expressions refuse a count above 255, so
-- the check raised "invalid repetition count(s)" when evaluated: Android
-- phones could not store their token, and an Apple token's update could fail
-- the same way whenever the second branch was evaluated. The length is now
-- checked with length(), and the pattern only says which characters.
--
-- Nothing new is stored or learnt; same rule, written so it works.

alter table public.voip_tokens drop constraint voip_tokens_token_check;

alter table public.voip_tokens add constraint voip_tokens_token_check
  check (
    (topic <> 'android' and token ~ '^[0-9a-f]{32,200}$')
    or (topic = 'android' and length(token) between 100 and 400 and token ~ '^[A-Za-z0-9:_-]+$')
  );
