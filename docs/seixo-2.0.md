# Seixo 2.0: mailboxes and sealed sender

**Started 2026-12-08.** This document is the plan the work follows. Each
choice is marked **Decision Dn**, with the recommendation and what the
alternatives cost.

**All ten decisions were taken on 2026-12-08: Bruno accepted every
recommendation as written** (D1 24 h certificates; D2 one access key per
account; D3 identified first contact by ID/QR, sealed by invite; D4 delete on
receipt; D5 no server block list; D6 mute by asking contacts to send silent;
D7 voice messages stored once like photos; D8 size limit plus ~120
deliveries per mailbox per minute; D9 authenticated uploads; D10 old path off
after 6 weeks, or sooner if no account active in 14 days is still old).

It supersedes the short study of 2026-12-05 (kept only in working notes),
which got one thing wrong: it said sealed sender needed no server
certificates. It does. See "Why certificates" below; `docs/threat-model.md`
had it right since 2026-09-10.

---

## 1. What changes, in one paragraph

Today every message is written into a **conversation** (`channels`,
`channel_members`, `messages.channel_id`) by an **authenticated** request.
The server therefore knows who is in every conversation, and at the moment of
every insert it knows who sent it (`auth.uid()`). Seixo 2.0 replaces this with
Signal's model: every account has a **mailbox**; a message is addressed to a
recipient's mailbox and is deleted once that phone has it; and the sender's
identity travels **inside** an outer layer of encryption that only the
recipient can open (**sealed sender**), delivered by a request that carries no
login. Conversations and groups stop existing on the server: they live only on
the phones.

## 2. What the server will and will not know

This is the section the privacy policy, the FAQ, the "O que o servidor sabe"
screen and the App Privacy labels will be rewritten from, so it has to be
exact.

| | Today (1.22) | Seixo 2.0 |
|---|---|---|
| Who is in each conversation and group | Yes, stored (`channel_members`) while the conversation has messages | **No.** Not stored, not sent |
| Who sent a given message | Seen at insert (`auth.uid()`), not stored | **No**, for sealed messages (see D3 for the exceptions) |
| Who a message is for | Yes (through the channel) | **Yes**: the mailbox owner. Unavoidable: it has to deliver it and wake that phone |
| When, and how big | Yes | Yes |
| That account A uploaded an attachment, its size and time | Yes | Yes (see D9) |
| IP addresses (hosting logs, 1 day on the free plan) | Yes | **Yes, and this is the main limit**: a sealed delivery and the sender's own logged-in requests come from the same IP, close in time. Someone operating the server *in real time* could correlate them. Sealed sender protects the database, backups and anything retained; it does not make the operator blind to live traffic. Signal has the same limit and says so |
| Block lists | Stored on the server (`blocked_peers`) | **On the phone only** (see D5) |
| Muted conversations | Stored (`channel_members.muted`) | **On the phone only** (see D6) |
| Calls: who called whom | Seen (call-push is authenticated with the channel) | Who was called, not by whom (see section 7) |

The honest one-line claim after 2.0: *the server knows who receives messages
and when, but not who sends them nor who talks to whom; someone operating the
server live could still guess from IP addresses and timing.*

## 3. The cryptography

### 3.1 Use libsignal's sealed sender, not our own

`libsignal-protocol`, already the core of `packages/signal-native`, contains
Signal's sealed sender (`sealed_sender_encrypt`, `sealed_sender_decrypt`,
`SenderCertificate`, `ServerCertificate`). It is the audited implementation
used by Signal itself. Nothing here should be invented: the Rust crate gains
thin wrappers, nothing more.

The outer envelope (`UnidentifiedSenderMessageContent`) is encrypted to the
recipient's **identity key**, so only the recipient opens it. Inside it: the
sender's certificate and the ordinary Signal message (PreKey or Whisper) we
send today. `sealed_sender_decrypt` opens the outer layer, checks the
certificate, and decrypts the inner message with the right session, so the
receiving code no longer needs to be told who the sender is. That also
removes the clear `f` field from group messages (`groupEnvelope.ts`), the one
place the sender is in the clear today.

### 3.2 Why certificates

Without a certificate, sealed sender has a hole exactly where it matters
most: the **first** message from someone new. That message is a
PreKeySignalMessage carrying the sender's identity key, and the recipient
accepts that key on first use. A forger could claim to be account X, use their
own identity key, and the recipient would bind X to the forger's key. For an
existing conversation the session would fail, but for a first contact nothing
would stop it.

The certificate closes this: the server signs "account X has identity key K,
valid until T". The server is already the place every phone gets identity keys
from (`identities`), so this adds no trust that does not exist today; it
only makes that trust travel with the message.

### 3.3 The certificate service

- **Trust root**: an X25519/Ed25519 key pair made once, offline, on Bruno's
  machine. The **public** half is compiled into the app (and the demo
  account). The private half is kept offline (password manager or an
  encrypted file); it is only needed to sign a new server certificate.
- **Server certificate**: a second key pair, signed by the trust root, with an
  id. Its private key is a Supabase secret, used by one Edge Function. If it
  ever leaks, a new one is signed with the trust root and the old id is
  refused by the app (a revocation list compiled into the app, plus the
  announcements card to push people to update).
- **Sender certificate**: Edge Function `sender-certificate`, authenticated.
  Reads the caller's identity key **from the database** (never from the
  request), refuses restricted accounts, signs `{uuid, device 1, identity key,
  expires}`. Validity: **D1**.
- The phone keeps its certificate and asks for a new one when less than a
  third of its life is left.
- **Validity is judged at delivery, not at reading.** The recipient checks
  the certificate against the time the server accepted the message (the
  inbox row's `created_at`, set by the database, never by the sender), not
  against its own clock. Otherwise someone whose phone was off for three days
  could not read what was sent to them on the first. Signal does the same
  with its envelope's server timestamp.

**What the certificate service learns**: that account X is active and asked
for a certificate. The server already knows that from every other request.

**Decision D1 - certificate lifetime.** Recommended **24 hours**. Shorter
makes suspensions bite faster (section 8) and costs one tiny request per
active person per day. Signal uses about a day. Longer (7 days) would reduce
requests to nothing and let a suspended account keep sending sealed for a
week.

### 3.4 Access keys (who may deliver sealed to my mailbox)

A sealed delivery carries no login, so something has to stop anyone on the
internet from filling a stranger's mailbox. Signal's answer, used here:

- Every account makes a random 16-byte **access key**. The server stores only
  a hash of it next to the mailbox.
- The key is given to contacts **inside** end-to-end encrypted messages
  (the same way the profile travels since 1.21).
- A sealed delivery must present the key; the server checks the hash.
- Someone who does not have the key (a first contact) sends **identified**:
  a logged-in delivery, exactly like today, which the server can check against
  blocks and restrictions. The recipient's reply carries the access key, and
  from then on it is sealed.

**Decision D2 - one key per account, or one per contact.** Recommended **one
per account** (Signal's choice). One key per contact makes blocking trivial
(delete that contact's hash) but gives every sender a stable pseudonym on the
server: "mailbox B keeps receiving from key #3" is a link between deliveries,
which is most of what sealed sender is meant to remove. With one key,
blocking someone means making a new key and sending it to every other contact
(section 5); blocks are rare, so that cost is paid rarely.

**One envelope format for both doors (decided while building step 4,
2026-12-08).** "Identified" describes only how a message is delivered (logged
in, without an access key), not what it looks like: every inbox envelope is
a sealed sender message with its certificate inside. The alternative, an
identified envelope carrying a plain `from` field, would make the recipient
believe whatever that field said, which reopens exactly the first-contact
forgery of 3.2. The server knows the sender of an identified delivery anyway
(it is logged in); the certificate is what lets the recipient know it too.

**Decision D3 - first contact.** Recommended: **identified for a first
contact by ID or QR, sealed for invites.** An invite link can carry the
inviter's access key inside the link (it never reaches the server: the part
after `#` stays on the phone), so someone arriving by invite can send their
very first message sealed. A contact added by typing an ID has no key yet and
sends identified, which tells the server "A wrote to B for the first time",
once. Alternative: an "accept sealed from anyone" setting per account (Signal
has it, off by default); not recommended now, it reopens the spam question.

## 4. The server: tables and functions

### 4.1 New

```
mailbox (owner = identities.user_id)
  access_key_hash   bytea     -- SHA-256 of the current access key
  accepts_sealed    boolean   -- false until the app has made a key

inbox                          -- replaces messages
  id           uuid
  recipient_id uuid           -- the mailbox owner
  envelope     text           -- sealed (or identified) ciphertext
  sealed       boolean        -- whether this was a sealed delivery
  created_at, expires_at
  silent       boolean        -- see D6
  -- no sender column, no conversation column
```

- **RLS**: `select` and `delete` only where `recipient_id = auth.uid()`. No
  `insert` policy at all: every insert goes through one of two functions.
- `deliver_identified(recipient, envelope, expires_at, silent)`:
  authenticated; refuses restricted senders and recipients who blocked the
  sender (D5 says what remains of server blocks); refuses unknown recipients;
  size limit.
- `deliver_sealed(recipient, access_key, envelope, expires_at, silent)`:
  callable **without login** (anon role), `security definer`; checks the
  access key hash; size limit; rate limit per mailbox (D8). The app calls it
  through a separate Supabase client that never carries the session token, or
  the login would ride along and undo the whole thing.
- Realtime: the phone subscribes to `inbox` filtered by its own
  `recipient_id`. One subscription instead of one per conversation, which also
  ends the "socket per conversation" fragility `useMessageSync` works around.
- Notification trigger on `inbox` insert: push to the mailbox owner only.
  Nothing to exclude, so no own-message notifications, so no Apple
  notification-filtering entitlement.
- **Acknowledgement**: the phone deletes a row once it has decrypted it (or
  given up on it). `expires_at` remains a ceiling for phones that never come
  back.

**Decision D4 - delete on receipt.** Recommended **yes**. Today a message
stays on the server until its timer runs out, even after it was read, because
both people read the same row. In a mailbox only one phone ever reads a row,
so keeping it after delivery serves nothing and is more for the server to
hold. The cost: a phone restored from a recovery backup gets no past messages
from the server; it gets none today either (old sessions cannot decrypt them).

### 4.2 Removed (in the second release, see section 10)

`channels`, `channel_members`, `messages`, `create_direct_channel`,
`create_group_channel`, `add_group_member`, `remove_group_member`,
`delete_group_channel`, `set_channel_muted`, `is_channel_member`,
`mark_channel_used`, `notify_channel_members`, `notify_group_member_added`,
`refuse_restricted_membership`, `refuse_restricted_sender`, the cron
`purge-empty-stale-channels`, and `blocked_peers` (D5).

## 5. Blocking

Today the server filters: a blocked person's messages are refused or not
notified (`0012`). With sealed delivery the server does not know who is
sending, so it cannot filter.

New behaviour:
1. The blocking phone drops anything from the blocked person after opening
   the outer envelope (it learns the sender there).
2. It makes a **new access key**, uploads its hash, and sends the new key to
   every other contact in an ordinary encrypted message. The blocked person
   keeps the old key, which no longer works.
3. The blocked person can still deliver **identified**. There the server does
   know the sender, so a server check is still possible.

**Decision D5 - keep a server-side block list for identified deliveries?**
Recommended **no**: drop `blocked_peers` entirely and let the phone discard.
Keeping it means the server holds "B blocked A" permanently, which today it
does (by design, "a standing safety preference"), and 2.0 is the chance to
stop. The cost: a blocked person can still make the blocked phone receive one
identified delivery at a time, silently discarded, and wake it with a push.
Alternative: keep it only for identified deliveries (stops the push), at the
cost of keeping the list.

## 6. Notifications and muting

Push goes to the mailbox owner only, as a generic "Tens uma mensagem nova"
exactly as today; content never leaves the phone.

Muting is the hard part: the server no longer knows which conversation a
delivery belongs to, so it cannot skip the push.

**Decision D6 - how to mute.** Options:
- **(a) Mute decided on the phone, via the notification extension.** On iOS
  the extension (`app/ios-extensions/NotificationService.swift`) opens the
  envelope, sees the conversation, and if it is muted marks the notification
  `passive` (no sound, no banner, no wake, just the list). On Android the app
  receives a data message and decides itself. This needs the Signal store
  readable from the extension (shared app group, Rust linked into the
  extension): real native work, only provable by an EAS build. It also opens
  the door to showing the sender's name in notifications later.
- **(b) Ask contacts not to ring.** The muting person tells the members of the
  muted conversation (encrypted) "send to me as silent"; their apps then set
  `silent` on deliveries in that conversation. The server sees silent flags,
  as today, and learns nothing about which conversation. No native work, but
  it depends on others' apps and on them being updated.
- **(c) Drop per-conversation muting** in 2.0 and bring it back later.

Recommended **(b) for 2.0, (a) later**: it keeps the feature without
native extension work in the riskiest release, and (a) can replace it
quietly afterwards.

## 7. Calls

- Call signals (offer, answer, ICE, hang-up) are ordinary sealed messages, as
  they are ordinary messages today.
- The **VoIP / Android ring push** (`call-push`) is today authenticated and
  checks that both are in a channel and that the callee `accepts_calls`. In
  2.0 it becomes sealed: the caller presents the callee's **access key**
  instead of a login, so the server learns "someone is calling B", not who.
- `accepts_calls` moves to the phone: an account that does not accept calls
  simply does not answer the offer, and its app tells its contacts (encrypted)
  so their apps do not offer the call button. The server forgets it.
- TURN credentials (`call-turn`) stay authenticated: the server learns that A
  is in some call at that time. Together with "someone is calling B" a few
  seconds earlier, a live operator could guess. Stated, not solved.

## 8. Moderation, reports, suspensions

App Store rules require reporting and blocking for anything users write, so
this cannot be dropped.

- **Reports** keep working: the reporter's phone opened the message, so it
  knows the sender and sends the report with the decrypted evidence, as today.
  New limit: the server **cannot verify** that the reported person really
  sent it, because it never saw the sender. A false report could frame
  someone. Moderation stays manual (Bruno reads each one), so this is a
  judgement the moderator makes, and the report screen should say that
  evidence is what the reporter submitted.
  Signal's answer to provable reports is "message franking"; not worth it at
  this size. Noted for later.
- **Suspensions**: a restricted account is refused new sender certificates
  (3.3), and identified deliveries are refused as today. Within the
  certificate lifetime (D1) it can no longer send sealed: recipients' phones
  reject an expired certificate.
- `reports.channel_id` and `reports.message_id` lose their meaning; reports
  will name the reported account and carry the evidence only.

## 9. Groups

- **Membership lives on the phones.** A group is a random 16-byte group id,
  a name, a photo, an owner and a member list, all inside encrypted messages.
- Sending to a group = one sealed delivery per member (Seixo already encrypts
  once per member, so the cost is unchanged; what changes is that each copy
  goes to its own mailbox instead of one row holding all copies).
- Group control messages (all encrypted, all from the owner, rejected from
  anyone else, as `groupPhoto` already is): `groupCreate`, `groupAdd`,
  `groupRemove`, `groupRename`, `groupPhoto`, `groupEnd`, `groupLeave` (from
  any member). Every message to a group carries its group id and a small
  **membership version** number, so a phone that missed a control message can
  notice and ask the owner for the current list.
- Removing someone: they stop receiving because nobody's app sends to them
  any more. The server never knew they were in it.

**Decision D7 - attachments in groups.** A photo is already sealed once and
stored once (`attachment.rs`); only the key travels per member. Keep that.
Nothing to decide unless the per-member fan-out of *voice messages* (sent
inline, up to ~1 MB, times N members) proves too heavy for the free plan's
egress. Recommended: move voice messages to the attachment path in 2.0 so the
large part is stored once.

## 10. The transition (the riskiest part)

Phones will not all update on the same day, and Android users update by hand
from GitHub. For some weeks old (channel) and new (mailbox) apps must talk to
each other.

**Release A (2.0):**
- The app publishes `mailbox.accepts_sealed = true` and its access key hash.
  That flag is how other phones know it understands the new path. (It tells the
  server which accounts run 2.0; it already sees that from the requests.)
- Sending: if the peer's mailbox accepts sealed **and** we have their key,
  send sealed to the mailbox; else if their mailbox exists, send identified;
  else (old app) write to the old channel exactly as today.
- Receiving: read both the mailbox and the old channels.
- Groups with any old-app member keep using the old channel for everyone
  until all members are on 2.0, then switch (the owner's app decides and
  announces it).
- Conversations are re-keyed locally: today the conversation id **is** the
  channel id (stores, attachments, call state). In 2.0 a one-to-one
  conversation is identified by the peer's account id and a group by its group
  id. A migration on the phone maps old channel ids to the new ones, once.

**Between releases:** watch on the server how many accounts still have no
mailbox, and use the announcements card (`min_app_version`) to ask the rest to
update.

**Release B (2.1):** remove the channel path from the app; then, after
Bruno confirms, a migration drops the old tables and functions. Old apps
stop working from then on: **Decision D10 - how long to wait between A and B.**
Recommended: until no account active in the last 14 days is on an old app, or
6 weeks, whichever is first; the rest see a "update to keep using Seixo"
notice.

## 11. The demo account

The demo account runs Signal on the server, in WebAssembly built from the same
Rust crate (`supabase/functions/demo-account`). It must:
- open sealed envelopes (needs the trust root public key) and get its own
  sender certificate to reply sealed;
- have a mailbox and an access key, and give its key to whoever writes to it;
- replace `queue_for_demo_account()` (a trigger on `messages` keyed by
  channel) with a trigger on `inbox` where `recipient_id` is the demo account.

The disclosure stays true and needs one more line: messages sent *to* the demo
account are read by the server, so the server also learns who sent them,
because it is the recipient.

**Decided 2026-12-08 (Bruno): not in release A.** The demo account keeps no
mailbox and stays on the old path until release B, when the old path closes
and this section becomes necessary. In release A every phone chooses the path
per person, and a person with no mailbox is reached through the old channel,
so App Review meets the demo account exactly as it was approved: the
conversation opens through a channel, the account speaks first, the photo
goes the old way. Nothing in the disclosure changes in release A. The app
also refuses to treat the demo account as having a mailbox
(`peerHasMailbox`), so a mailbox made for it by mistake would change
nothing.

## 12. Everything else that touches channels

From the code as of 2026-12-08, each needs a change; listed so none is
forgotten:

- `app/src/transport/messages.ts`, `channels.ts`: replaced by `mailbox.ts`.
- `app/src/messaging/useMessageSync.ts`: one subscription, one fetch.
- `app/src/messaging/ingest.ts`: sealed decrypt returns the sender; routing to
  a conversation by peer or group id; acknowledgement (delete).
- `app/src/messaging/groupEnvelope.ts`, `sendToGroup.ts`, `encryptForPeer.ts`.
- `app/src/messaging/attachments.ts` and the storage policies: today an
  attachment is readable by "members of the message's channel". New: object
  names are random 128-bit ids that travel only inside encrypted messages;
  read allowed to any logged-in account that knows the name (D9).
- `app/src/calls/callManager.ts`, Edge Functions `call-push`, `call-turn`.
- `app/src/store/conversationsStore.ts`, `messagesStore.ts` (keys).
- Invites: `redeem_invite` today creates a channel; in 2.0 it only marks the
  invite used, and the link carries the access key (D3).
- Delete account (`delete-account`): deletes the mailbox and inbox rows.
- `what-the-host-sees`, `MessageServerViewScreen`, `ServerFootprintScreen`:
  show the new shape.
- `docs/threat-model.md`, `docs/privacy-policy.md`, `docs/terms-of-use.md`,
  `docs/faq.md`, the three published languages in `Seixo-Legal`, App Privacy
  labels, in-app strings in pt/en/es.

**Decision D8 - abuse limits on sealed delivery.** Recommended: a size limit
equal to today's, and a ceiling of deliveries per mailbox per minute (for
example 120) after which `deliver_sealed` refuses for a minute. It slows a
flood by someone who has the key, without knowing who they are. Blocking then
rotates the key.

**Decision D9 - attachment uploads.** Uploads stay authenticated: the server
learns "A uploaded 300 KB at 12:00", and if mailbox B receives something at
12:00 a live operator could link them. Making uploads anonymous needs a
separate upload grant and is not worth it now. Recommended: keep authenticated
uploads, state it.

## 13. Order of work

Each step ends in something checkable; nothing reaches the live database or
the stores without Bruno's yes.

1. **This document**, and Bruno's answers to D1 to D10.
2. **Rust**: wrappers for sealed sender encrypt/decrypt, certificate check,
   trust root and server certificate generation (a small `bin` tool run on
   Bruno's machine). Tests in Rust: round trip, forged sender refused, expired
   certificate refused, wrong trust root refused. Rebuild iOS (EAS) and
   Android (cargo-ndk) libraries and the demo account's wasm.
3. **Server, additive only**: migration with `mailbox`, `inbox`, the two
   delivery functions, RLS, notification trigger, purge cron; Edge Function
   `sender-certificate`. Old tables untouched. Tested with SQL and two test
   accounts before any app uses it.
4. **App, receiving**: read the mailbox, open sealed envelopes, local
   conversation ids and the one-time migration of stores.
5. **App, sending**: access keys (make, share, rotate), choice of path per
   peer, groups by mailbox, invites with the key.
6. **Calls, blocking, muting, reports** on the new path.
7. **Demo account** on the new path: moved to release B (section 11).
8. **Two-phone tests** on each platform: old-to-new and new-to-new, one to
   one, groups mixed, calls, block, invite, reinstall from recovery backup.
9. **Texts**: threat model, privacy policy, terms, FAQ, three languages,
   App Privacy labels, store notes. Build, submit (iOS) and publish the APK.
10. **Release B** after D10.

Estimate unchanged: about 8 to 12 working sessions, plus testing on real
phones, and two App Store reviews.

## 14. Progress

- **2026-12-08, step 1 done:** D1 to D10 decided.
- **2026-12-08, step 2 (Rust) written and tested on Windows:**
  `packages/signal-native/rust/src/sealed.rs` adds `sealed_encrypt`,
  `sealed_decrypt` (takes a list of trust roots and the server's receive
  time) and `sender_certificate_info` to the app's module, and the issuing
  functions used only off the phone. `src/bin/seixo-certificates.rs` makes the
  trust root and server certificates; private keys go to the terminal only,
  never to disk. Nine tests: round trip of a first message and a reply;
  sealed and ordinary messages sharing one session (the transition); another
  authority's certificate refused; several trust roots accepted; a stolen
  certificate used by someone else refused by the recipient ("does not
  match"); expiry judged at delivery; the sender refusing a certificate that
  is not its own; only the recipient can open. All 31 crate tests pass.
  **Not done yet** (needed only when the app uses it): rebuild the iOS
  library (EAS), the Android `.so` (cargo-ndk) and the demo account's wasm;
  the Expo module's Swift/Kotlin glue for the three new functions; making
  the real trust root (Bruno, on his machine).
- **2026-12-08, step 3 (server, first half) live:** migration
  `0047_mailboxes` applied with Bruno's yes, after a full run in a
  rolled-back transaction on the live database (26 checks: ownership, the
  logged-in sealed delivery refused, identical answers for wrong key and
  unknown mailbox, expiry and size limits, no direct writes, key rotation,
  the 120-per-minute limit). No app uses it yet; old messages untouched.
  Not testable that way, so still to prove with the app: Realtime on
  `inbox`. **Still to do in step 3:** the `sender-certificate` Edge
  Function (needs the trust root and server key from Bruno's machine).
- **2026-12-08, step 3 (server, second half) live:**
  `packages/sender-certificate` (WebAssembly that signs, refuses a server
  key that does not match its certificate and anything that is not an
  account id) and the Edge Function `sender-certificate` (identity key from
  the database, restricted accounts refused, 24 h). Tested before going
  live: interop with the app's module in Rust, and the embedded WebAssembly
  run in Node, its certificate accepted by `seixo-certificates check` under
  the right root and refused under another.
  With Bruno's authorisation, the keys were made on his machine without any
  private key being shown: the trust root's private half was written to a
  file in his Documents for him to move into his password manager; the
  server key went straight into the Supabase secrets
  `SEALED_SERVER_CERTIFICATE` and `SEALED_SERVER_PRIVATE_KEY` (server key id
  1), after a local check that a certificate signed with it validates under
  the root. The function is deployed (`--no-verify-jwt`; it checks the
  session itself) and answers 401 without a session; the signing path inside
  Deno is first exercised by the app in step 4.
  First deploy never started: the WebAssembly was embedded as ~2800 string
  pieces joined with `+`, which Deno did not finish parsing. One literal on
  one line works.

  **Trust root public key (goes into the app, public by design):**
  `BZBeBD3Z+a2i511P62p0TMT72lwNBhHUsIJmfgmfzl8k`
- **2026-12-08, step 4 (app receiving) written, not yet on a phone:**
  native bridge (`sealedEncrypt`, `sealedDecrypt`, `senderCertificateInfo`
  in Kotlin, Swift and TypeScript; Android `.so` rebuilt with cargo-ndk for
  all four ABIs; Kotlin compiles with Gradle; Swift only provable on EAS).
  App: `transport/mailbox.ts` (access key in the secure store, its hash in
  `mailboxes`, inbox fetch, realtime, delete), `crypto/senderCertificate.ts`
  (fetched when needed, renewed with 8 h left), `messaging/inboxSync.ts`
  (one queue in arrival order; opens each envelope, judges the certificate at
  the row's `created_at`, drops self and blocked senders, routes to the
  existing conversation with that person or a new one only on this phone,
  then deletes the row; a changed identity key leaves the row for later).
  `ingest.ts` split so both paths share everything after decryption.
  **A transition hazard found and closed:** once two 2.0 phones talk only
  through mailboxes, their old server conversation empties, the hourly purge
  removes it, and the launch reconcile drops conversations the server no
  longer lists, so the conversation would have vanished from both phones.
  Conversations the mailbox has carried are now marked `local` and the
  reconcile keeps them. Groups through the mailbox come with step 5.
  Nothing can be sent to a mailbox yet (step 5), so this is proven on phones
  together with sending.
- **2026-12-08, step 5a (app sending, one to one) written, not yet on a
  phone:** `messaging/sendDirect.ts` is now the only way a one-to-one
  message leaves the phone (conversation screen, call signals, profile).
  Per message it picks: the peer's mailbox sealed (their access key held),
  their mailbox identified (they have a mailbox, no key yet; also the
  fallback when the server refuses a key that was replaced), or the old
  conversation (no mailbox, or this phone has no certificate). A `dm-`
  conversation has no old channel and only ever goes by mailbox. "Has a
  mailbox" is remembered once seen; "has none" is asked again after 10
  minutes, so a contact who updates starts receiving through it soon after.
  Sealed delivery uses a second Supabase client that never has a session
  (`transport/delivery.ts`); the server refuses a logged-in sealed delivery,
  so a mistake there fails loudly. The envelope is sealed once and goes
  through either door unchanged.
  **Access keys travel** in payload field `y`, added to every mailbox
  message just before sealing (`withAccessKey`), so a changed key reaches
  each contact with the next message. A padded voice message loses exactly
  as much padding as the key adds: the size bucket holds (checked). Keys
  received are kept per contact in AsyncStorage
  (`transport/peerAccessKeys.ts`), only from one-to-one messages, and are
  cleared on account deletion and panic wipe.
  Still to do in step 5: groups by mailbox (section 9: membership on the
  phones, control messages, mixed groups during the transition) and
  invites carrying the key. Key rotation on block is step 6.
- **2026-12-08, step 5b (groups, invites, conversations on the phones)
  written, not yet on a phone.** One change from section 9, on purpose:
  **membership stays on the server during release A.** Old-app members
  need `channel_members` to receive at all, so moving membership onto the
  phones belongs with release B. What moves now is the traffic:
  - A group message goes through mailboxes when every other member has
    one (`sendGroupThroughMailboxes`); otherwise the old single row, which
    everyone can read. Each sender decides per message, no announcement
    needed, because 2.0 phones read both paths. One sealed copy per member,
    each carrying the group id (`c`) and an id the sender makes (`u`), so
    replies, reactions, edits and deletions point at the same message on
    every phone. A copy is accepted only from someone in that group: the
    phone's member list, or the server's when the list does not name them.
  - Migration **0048** (`note_channel_used`, written, **not applied**): a
    channel whose traffic moved to mailboxes gets no rows, and the 0026
    purge would delete a new all-2.0 group after a week, member list and
    all. The app sets the same one bit, once per launch.
  - A new conversation with someone who has a mailbox makes **no server
    channel** (`dm-<peer>`); deleting it is local, and the old fetch and
    subscription skip it. With someone on an old app, a channel as before.
    Before making a `dm-` conversation on arrival, the phone waits for its
    first reconcile, so an old channel with that person is found instead
    of a second conversation. Muting a `dm-` conversation is local only
    until step 6 (D6).
  - Invites carry the key after a dot, `#<code>.<key>` (D3). Old builds
    read up to the dot and redeem the code as before (checked). The invite
    page needs its pattern widened to accept the dot: changed in
    `seixo-invite-site`, **not published**. The key is kept only after the
    server confirms whose invite it is.
  - **Found, not yet fixed: attachments.** The storage policies (0027)
    accept and serve an object only when a row in `messages` has its name,
    and the purge deletes any object without one after a minute. Photos,
    GIFs, made stickers and files sent through a mailbox therefore fail.
    Next: migration 0049 with object names `m/<expiry>/<random id>` that
    travel inside the message, upload first and send after, readable by any
    logged-in account that knows the name (D9), purged by the expiry in the
    name; the app sends that name only when every recipient has a mailbox.
- **2026-12-08, step 5c (attachments through mailboxes) written, not yet on
  a phone.** Migration **0049** (`0049_mailbox_attachments.sql`, written,
  **not applied**): objects named `m/<expiry in Unix seconds>/<random
  UUID>`; upload logged in (D9), refused for a restricted account, at most
  30 per account per minute (counts kept two minutes), and only with an
  expiry between now and 25 hours ahead; read by any logged-in account that
  knows the name, until the expiry; the purge (`claim_expired_attachments`
  and its cron condition, redefined) removes them once the expiry passes,
  and old-path objects exactly as before.
  App: the name travels inside the message (`o` in an image or file).
  Before a photo or file is sent, the phone decides (`attachmentsGoByMailbox`):
  when every recipient has a mailbox, it uploads first under a new name and
  then sends, so a failed upload sends nothing; otherwise the old order
  (message, then upload named after its row), and the message is pinned to
  the old path (`oldPathOnly`), since the mailbox path has no row to name
  it after. Receiving and resumed fetches use the name when there is one.
  Names are made in lower case: iOS writes UUIDs in capitals and the
  server's pattern is lower case.
- **2026-12-08, migrations 0048 and 0049 applied** (Bruno's yes), each first
  run inside a transaction that was undone, with checks: 0048, a stranger
  cannot mark a channel, `anon` is refused, a member can. 0049, names
  parsed strictly (upper case, old-style and `..` refused); a valid upload
  accepted, a past expiry, an expiry over 25 hours and an old-style name
  with no message refused; another account reads by name, sees no old-path
  objects; `anon` reads nothing and cannot call the check; 30 uploads a
  minute then refused; a suspended account refused; the purge takes an
  expired mailbox object and keeps a live one. Nothing remained after the
  test. Applied as `0048_note_channel_used` and `0049_mailbox_attachments`.
- **2026-12-08, first phone test (old path kept working).** Huawei P20 Lite
  with an Android development build of this branch (account 2534ac81), and
  the iPhone's older "Seixo Dev" build (5dbb1aa5) running this branch's
  JavaScript over Metro but without the new native library. The Huawei made
  its mailbox and got a sender certificate from the live function (200,
  the signing path in Deno proven with a real session). The iPhone build,
  having no sealed sender, made no mailbox, as intended. Every send from
  the Huawei asked `mailbox_accepts_sealed`, got no, and went the old way:
  text, a photo (stored named after its message), a voice message, and the
  group with a third account still on the store app. No decrypt or send
  errors in the Metro log. Not yet tested: anything sealed, which needs a
  second phone with a 2.0 native build.
- **2026-12-08, first sealed test, two 2.0 phones** (Huawei, Android dev
  build 2534ac81; iPhone, iOS dev build from EAS 439b5d9d, 5dbb1aa5; the
  Swift bridge compiled on the first try, and the `.ipa` carries it). The
  iPhone made its mailbox on launch. In their existing conversation: the
  first message went **identified** (no key yet), every one after it
  **sealed** (`deliver_sealed`, no session on the request, both ways), and
  no row went into `messages` from then on. Two photos, one each way,
  uploaded first under `m/<expiry>/<uuid>` and fetched by the other phone
  within two seconds. Each inbox row was deleted by its recipient, usually
  within a second (realtime working on `inbox`). No errors in the Metro log.
  A group with the two accounts was created and the second added, but no
  message was sent in it; voice messages not tried yet.
  Then, in the new group of the two accounts: messages went sealed, one
  copy per member, and the first one marked the group's channel as used
  (`note_channel_used`, `ever_used` now true, so the purge keeps it). A
  photo in the group was uploaded under an `m/` name and its inbox row was
  taken two seconds later. Every inbox row was consumed; none waited. No
  errors on either phone. The logs could not show the photo being fetched
  or which delivery was a voice message (entries arrived late or not at
  all during the test), so those rest on what was seen on the screens.
  Bruno confirmed on the screens that the group photo and the voice
  messages arrived and played. **Step 5 done and proven on two phones.**
- **2026-12-08, step 6 written** (not yet on phones). Migration 0050 tried
  in a rolled-back transaction (wrong or malformed key: nothing; right key:
  the VoIP token; only service_role may call it; a report without a channel
  between two accounts with mailboxes accepted), then applied. call-push
  deployed as version 9 (verify_jwt still off, as before); probed: a wrong
  key gives `sent: false`, the old path still wants a session.
  - Blocking: a new access key (`rotateOwnAccessKey`), uploaded before
    anything else, then a silent message to every one-to-one contact
    reached through a mailbox carrying it (payload `j`). A copy for a
    blocked person, in a group or one to one, carries no key at all, so
    the rotation is not undone through a shared group. The blocked person
    can then deliver only identified; the phone drops what they send.
    `blocked_peers` is still written for the old path (D5).
  - Muting (D6): the person who mutes tells the conversation (payload `b`,
    silent), and the others' phones mark what they send there silent
    (`quietRequests.ts`, kept per person and per group). A conversation
    muted before 2.0 is told person by person, the first time something
    from them arrives through a mailbox, so at most that one message rang.
    The server flag (`setChannelMuted`) is still set for the old path.
  - Calls: `call_push_target_sealed` (0050) and a second way into
    call-push, not logged in, with the callee's access key, so the server
    is not told who rings whom. Used whenever the phone holds the key; the
    channel way stays for a contact whose key it lacks.
  - Reports: allowed without a channel when both accounts have a mailbox
    (0050); the app sends channel and message id as null for a phone-only
    conversation. Gives up 0029's "nobody reports a stranger", which the
    server can no longer judge (said in the migration).
  - A ban (`moderate`) did not empty or close the banned account's
    mailbox: closed by migration 0051 (see below). Its sealed deliveries
    cannot be stopped before its certificate runs out (at most a day).
- **2026-12-08, step 6 on two phones** (same two dev builds, JS through
  Metro).
  - Calls, app closed on the other phone, both ways: the Huawei rang through
    FCM and stopped on the cancel push; the iPhone rang through CallKit and
    ended on the caller's hang-up. All four call-push requests took the
    sealed path: their bodies were 137 and 151 bytes, exactly the size of
    `recipient` + `access_key` + `call_id` (+ `cancel`); the channel path's
    body is about 85.
  - Blocking (iPhone blocked the Huawei, 18:09:36): the new key hash was
    uploaded 0.3 s after the block row. The Huawei's next message was
    refused at the sealed door (401, the old key) and went identified, as
    designed. After unblocking (18:10:11), the iPhone's message went sealed.
    No key notices were sent, as expected: the iPhone has no other contact
    with a mailbox.
  - Report from the existing conversation: accepted with its channel (it
    still has one), and report-notify handled it. The channel-less form was
    proven only in the rolled-back test.
  - Muting: nothing in the server logs can show it (a quiet request is just
    another sealed delivery), so it rests on what was seen on the phones.
    Bruno confirmed: with the conversation muted, the message arrived
    without a notification; and the Huawei's message sent while blocked
    never appeared on the iPhone. **Step 6 done and proven on two phones.**
- **2026-12-08, step 7 settled: the demo account stays on the old path
  until release B** (section 11). The app refuses to treat it as having a
  mailbox. Tested from the iPhone (2.0 dev build): two messages to the demo
  account went as `messages` rows in its channel, with no mailbox question
  and no delivery to an inbox, and the demo account answered each within
  three seconds, through the old path as before.
- **2026-12-08, step 8, old build with new build** (the store app, build 39,
  on the iPhone, with the Huawei's 2.0 dev build). The Huawei asked
  `mailbox_accepts_sealed`, got no, and everything went the old way: text
  both ways as `messages` rows, a photo each way stored under its message
  id, and a call each way through call-push's channel path (98-byte
  bodies, `channel_id` + `call_id`; 112 with `cancel`), because the Huawei
  holds no key for an account without a mailbox. No inbox traffic. Still to
  do in step 8: a mixed group, a fresh account (the demo account's photo),
  an invite carrying the key, and a restore from a recovery backup.
  Bruno, 2026-12-08: no time for those now; to be run before the builds
  are submitted (step 9). The ones with real risk are the restore (a new
  access key, contacts falling back to identified, messages sealed to the
  old session lost as on the old path) and the invite link, whose web page
  still rejects the `.key` form until the invite site change is published.
- **2026-12-08, restore attempt on the Huawei (2534ac81).** The recovery
  backup was made correctly (link-recovery-credentials 200, the derived
  login worked at once). The account was then deleted from the app (Delete
  account, 18:45:57) rather than the app's data cleared, so the restore at
  18:57 was refused with invalid credentials: correct, a deleted account
  cannot come back, and the app's "account gone" path applies. The
  deletion took the mailbox, inbox, identity, memberships and VoIP token
  with it (all zero afterwards), which proves account deletion on 2.0. The
  restore itself is still untested; it needs a new test account, a backup,
  and Android's "Clear data" (not Delete account) before restoring.
- **2026-12-08, restore on the Huawei, second try (eb3fe988, a new test
  account).** Made 19:00:29, mailbox at once. Restored 19:11:28 after a
  reinstall: login with the recovery credentials, identity written back,
  signed prekey republished, and the mailbox's hash replaced with a new
  access key (19:11:34); a sender certificate was fetched. No errors in the
  Metro log. Not yet seen: messages after the restore (none were exchanged,
  and the account had no conversation with the iPhone before the backup, so
  the "old key, fall back to identified" case was not exercised).
  Bruno, 2026-12-08: the remaining step 8 tests (mixed group, fresh account
  with the demo photo, invite with the key, messages after a restore) are
  left untested by his choice; he expects them to work. Moving on to step 9.
- **2026-12-08, step 9 (texts).** Privacy policy and FAQ rewritten for the
  two paths (Portuguese approved by Bruno), dated 8 December, and carried
  into the nine published pages on Seixo-Legal branch `v2.0.0` (not yet
  merged or published): the Portuguese policy regenerated from the source,
  checked line for line against the converter; the FAQ and the English and
  Spanish pages edited in place so nothing else moves, with the same list
  structure in all three languages. Terms: an expelled account can still
  send sealed for up to a day (its certificate) and what it left in other
  mailboxes is not deleted; said in all three. Threat model: a 2.0 section,
  and pointers from the old "unlogged sender" claims. App: "What the server
  saw" explains a mailbox message instead of calling it gone (certain only
  for one-to-one conversations marked local; groups get both possibilities
  in the "gone" footer); "What the server knows" reads the mailbox (key
  fingerprint, last change, deliveries waiting) and lists sealed senders and
  the access key among what is not there. App Privacy labels: no change for
  release A (nothing new is held in readable form, and the social graph
  still exists for groups and old conversations); revisit at release B.
- **2026-12-08, migration 0051 (applied the same day, after Bruno's yes).** A ban
  now closes the account's mailbox through triggers on
  `account_restrictions`: inbox emptied, `accepts_sealed` false (kept false
  when the app upserts its mailbox), identified deliveries to it refused as
  `no_mailbox`, call token removed. A suspension closes nothing. Tested on
  the live database inside a transaction that was then rolled back, on the
  Huawei test account (eb3fe988): suspended left everything open; banned
  emptied the inbox, closed the mailbox and removed the call token; the
  reopen attempt stayed closed; an identified delivery was refused with
  P0002 `no_mailbox`; `mailbox_accepts_sealed` false. Checked afterwards
  that no function, trigger or test row remained. No account is banned
  today, so the backfill at the end changes nothing.  Applied 2026-12-08: the three triggers enabled, their functions not
  callable by anon or authenticated, both existing mailboxes still open.
- **2026-12-09, the two step 9 screens and a closed account, on the
  iPhone** (JS through Metro). "What the server saw" and "What the server
  knows" opened without errors (Bruno looked at both). Sending to the
  deleted Huawei test account (2534ac81) failed with no explanation: in a
  conversation that started on the server and was later marked local, the
  app fell back to the old channel, which went with the account, and got a
  row-level security error. Now `sendDirect` says `no_mailbox` when a
  conversation marked local reaches someone who no longer has a mailbox
  (asked once more directly, so a dropped connection is not taken for a
  closed account), and the conversation shows "you can no longer send
  messages to this person" in all three languages, without saying whether
  they left or were expelled. Seen on the iPhone.
- **2026-12-09, drawings behind conversations (Bruno's idea for 2.0).** Our
  own line drawings (pebbles, a sealed letter, a padlock, a mailbox, a key,
  a speech bubble), one 180-unit SVG pattern tile at 9 % (light) or 11 %
  (dark) opacity in the secondary text colour, behind every conversation
  (`ChatBackdrop`). On by default; Settings, Appearance has a switch for a
  plain background. Seen on the iPhone; Bruno kept it as drawn.
- **2026-12-09, two 2.0 apps that had never talked could not start
  (migration 0052, applied).** Starting a conversation reads the other
  person's identity key, and `identities` shows a row only to people who
  share a server channel; a conversation between two 2.0 apps makes none,
  so the first contact failed with "Could not find identity". The step 5
  tests missed it because those two phones already shared a channel.
  `peer_identity(peer)` returns only the identity key and registration id
  to any logged-in account, and nothing (as for an unknown id) to a
  restricted caller, about an expelled account, or across a block. The app
  reads it there, for sessions and for the safety number. Tested in a
  rolled-back transaction, then on the two phones: iPhone to Huawei
  (eb3fe988), no server channel made, identified, identified, then sealed.
- **2026-12-09, the seal in one-to-one conversations.** A small letter in
  the header says how messages to this person go: sealed (closed, accent
  colour), almost sealed (closed, grey: they have a mailbox but their key
  has not arrived) or the old route (open, grey: an older version). Tapping
  it explains, in three languages. Not shown for groups, the demo account,
  a closed account, or when the server could not be asked
  (`directRoute` in `sendDirect.ts`). Beside the name on iOS; with the
  buttons on the right on Android, whose header draws only the plain title
  text over a custom title (the colour and initial beside the name are not
  seen there either, which predates this). Seen on both phones.
- **2026-12-09, a welcome to 2.0, once.** Over the conversation list, to
  someone who used Seixo before and updated: sealed messages (and the
  seal), new conversations only on the phones, the drawings and where to
  turn them off, and that all this works with people who also have 2.0.
  "Get started" closes it for good (`welcomeStore`, persisted). An account
  created on 2.0 never sees it (onboarding marks it seen); someone
  restoring a backup does. Waits for the store to load, so it does not
  flash for someone who closed it. Seen on both phones.
