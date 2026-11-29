-- Android phones in voip_tokens, so a call can ring a closed Seixo on Android.
--
-- Why. iOS wakes a closed app for a call with a VoIP push (0038). Android's
-- equivalent is a high-priority Firebase Cloud Messaging (FCM) data message,
-- sent to an FCM registration token. The call-push Edge Function now sends
-- one or the other depending on the token it finds; this lets voip_tokens
-- hold the Android kind.
--
-- What it tells the server that it did not know:
-- - that an account uses Android: the topic is 'android' instead of an Apple
--   bundle id. The server could already guess the platform from how the app
--   talks to it, and the ordinary push token in push_tokens goes through Expo,
--   which knows it; this states it outright because the function needs it to
--   choose between Apple and Google.
-- - the phone's FCM token, the same kind of fact the Apple token already is.
-- Google, like Apple for iPhones, sees a push to a device carrying only the
-- call's random id. Who calls whom stays inside the encrypted messages.
--
-- Tokens: Apple's are hex; an FCM registration token is a longer string of
-- letters, digits, ':', '-' and '_'. Each kind is only accepted with its own
-- topic, so neither check loosens the other.

alter table public.voip_tokens drop constraint voip_tokens_token_check;
alter table public.voip_tokens drop constraint voip_tokens_topic_check;

alter table public.voip_tokens add constraint voip_tokens_topic_check
  check (topic in ('com.xeixos.seixo.voip', 'com.xeixos.seixo.dev.voip', 'android'));

alter table public.voip_tokens add constraint voip_tokens_token_check
  check (
    (topic <> 'android' and token ~ '^[0-9a-f]{32,200}$')
    or (topic = 'android' and token ~ '^[A-Za-z0-9:_-]{100,400}$')
  );
