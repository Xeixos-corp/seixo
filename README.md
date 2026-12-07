<div align="center">

<img src="docs/images/logo.png" width="96" alt="Seixo logo" />

# Seixo

**Encrypted messages with no phone number, no email and no name.**

[Português](README.pt.md) · English

[App Store](https://apps.apple.com/app/id6799254811) · [Android (APK)](https://github.com/Xeixos-corp/seixo/releases/latest) · [Privacy policy](https://xeixos-corp.github.io/Seixo-Legal/en.html) · [FAQ](https://xeixos-corp.github.io/Seixo-Legal/faq-en.html) · [For developers](docs/development.md)

</div>

---

Seixo is a messenger for iPhone and Android. You open it, it gives you a random ID, and that is
your account: nothing to fill in, nothing that points back to you. Your messages are encrypted on
your phone with the Signal Protocol before they leave it, and they disappear on a timer you choose.

- **No phone number, no email, no password.** An account is a random ID made on your phone. You
  start a conversation by sending someone an invite link, or by giving them your ID.
- **End-to-end encrypted, with the Signal Protocol.** Messages, photos, files, voice messages and
  calls are encrypted on your phone through the official `libsignal` library. The server only
  ever holds what it cannot read.
- **Messages that disappear.** From 30 seconds to a week, from both phones and from the server,
  even if nobody opens the app.
- **The server knows as little as possible, and says so.** The privacy policy lists, field by
  field, what is stored and for how long. In the app, any message can show you exactly what the
  server holds for it.
- **Open source.** The whole app and server are here, under the AGPL-3.0 licence.

## Screenshots

| | | | |
| :---: | :---: | :---: | :---: |
| <img src="docs/images/en-01-no-trace.jpg" width="200" alt="Messages that leave no trace" /> | <img src="docs/images/en-02-encrypted.jpg" width="200" alt="End-to-end encrypted" /> | <img src="docs/images/en-03-disappear.jpg" width="200" alt="Messages that disappear" /> | <img src="docs/images/en-07-no-phone-number.jpg" width="200" alt="No phone number, no email" /> |

## What you can do

Text, photos (sent without their location or camera data), files up to 10 MB, voice messages,
voice calls (also with the screen locked), your location once, groups of up to 10 people,
stickers (Seixo's own and ones you make from a photo), GIFs from your library, link previews made
only on your phone, and an optional profile with a name and photo that only the people you choose
can see. There is an app lock with Face ID or a code, and a panic code that wipes the phone's
copy of Seixo.

## Install

**iPhone:** search for "Seixo" on the [App Store](https://apps.apple.com/app/id6799254811)
(iOS 15.1 or later).

**Android:** Seixo is not on Google Play. Download `Seixo.apk` from the
[latest release](https://github.com/Xeixos-corp/seixo/releases/latest) on your phone and open it
(Android 7 or later). Android asks you to allow installing apps from your browser. Every release
lists the file's SHA-256 and the signing certificate's, so you can check that the file is ours;
all versions are signed with the same certificate, so an update installs over the previous one
and keeps your account.

## Privacy, in short

What the server sees, and for how long, is in the
[privacy policy](https://xeixos-corp.github.io/Seixo-Legal/en.html). The short version: which
conversations exist and which random IDs belong to them, when a message was sent and how big it
is, never what it says. Messages are deleted from the server when their timer ends. What Seixo
protects against, and what it does not, is in the [threat model](docs/threat-model.md).

## For developers

The app is built with Expo (React Native and TypeScript); the encryption is a Rust crate around
Signal's `libsignal-protocol`; the server is Supabase (PostgreSQL with row-level security, and
Edge Functions). How the repository is laid out and how to build it is in
[docs/development.md](docs/development.md).

## Licence and contact

Seixo is free software under the [GNU AGPL-3.0](LICENSE).

Questions, data requests, or a security issue to report:
[seixo.app@proton.me](mailto:seixo.app@proton.me). Please report security issues there rather than
in a public issue.
