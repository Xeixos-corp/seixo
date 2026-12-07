# Seixo for developers

> These are the working notes the project has kept since it began, moved here
> from the README on 2026-12-07. Parts are history (approaches that were tried
> and dropped, problems long since fixed) and are kept because the reasons
> still matter. For what the app does today, see the [README](../README.md);
> for the rules this repository is worked on by, see [AGENTS.md](../AGENTS.md).


See [`docs/threat-model.md`](threat-model.md) for what this app protects
against and what it explicitly does not.

## Layout

- `app/` — Expo (React Native + TypeScript) mobile app. Requires a custom dev
  client (`eas.json`) — **Expo Go will not work** with native modules
  (crypto, Tor) wired in.
- `app/modules/signal-native-expo/` — the real bridge between the app and the
  Rust crypto crate: a local **Expo Module** wrapping uniffi's standard
  Kotlin/Swift bindings. Android is built and verified (`gradlew
  assembleDebug` succeeds, real `libsignal-protocol` linked in — genuinely
  confirmed this time, not just "build succeeded"; see the 2026-08-06
  correction in `packages/signal-native/README.md` about a real autolinking
  bug that made every earlier version of this claim a false positive). iOS:
  the module loads correctly on a real device (three linking bugs found and
  fixed: autolinking discovery, EAS hook ordering, podspec deployment
  target), and as of 2026-08-07 the `production` build profile archives and
  signs cleanly end to end (two more Xcode-26-toolchain bugs found and
  fixed along the way: `fmt`'s `consteval` incompatibility,
  `expo-localization`'s non-exhaustive switch) — see
  `docs/threat-model.md`'s "Native crypto module autolinking" section and
  its four follow-ups for the full story. Shipped to TestFlight and
  installed on a real device on 2026-09-04; the real Signal Protocol
  calls (register identity, establish a session, send and receive an
  encrypted message) have since been exercised on iOS between two
  devices.
- `packages/signal-native/` — the Rust crate itself, wrapping
  `signalapp/libsignal`'s `libsignal-protocol`. No custom cryptography here —
  everything security-relevant is delegated to that audited crate. Real
  X3DH/PQXDH + Double Ratchet, proven via `cargo test` (two simulated devices
  exchanging encrypted messages) — see its README.
- `packages/signal-native-rn/` — **abandoned.** An earlier attempt to bridge
  the Rust crate as a React Native TurboModule via
  `uniffi-bindgen-react-native`. Kept only as a record of why it didn't work
  with Expo's autolinking — see its README before reviving this approach.
- `app/src/i18n/` — Portuguese/English/Spanish translations (`i18next` +
  `react-i18next` + `expo-localization`), auto-selected by device language
  with a Portuguese fallback. No manual language switcher. Every screen
  string lives in `locales/{pt,en,es}.json` — add a key there, not inline
  text, when adding UI copy.
- `supabase/` — database schema/migrations (metadata-minimized, TTL-purged,
  RLS-enforced) and the self-hosted Docker stack for later. Development
  currently targets Supabase Cloud — see `supabase/README.md`.
- `docs/` — threat model and other living design docs.

## Getting started (app, Android — buildable locally today)

```
cd app
npm install
cp .env.example .env   # fill in Supabase project URL + anon key
npx expo prebuild --platform android
cd android && ./gradlew assembleDebug
```

## Getting started (app, iOS — needs EAS Build; Tier 1 confirmed working 2026-07-26)

This dev machine has no Mac, so this path had to be verified via EAS Build's
cloud workers instead. Two tiers, cheapest first:

### Tier 1 — free, no Apple account, proves the Rust/Xcode build itself works

`eas.json`'s `development-simulator` profile builds for the iOS **Simulator**
(`ios.simulator: true`), which needs no Apple Developer Program membership
at all (verified against Expo's current docs before adding this — simulator
builds are explicitly Apple-account-free). The build itself succeeds
(`packages/signal-native/rust/build-ios.sh` genuinely cross-compiles the
Rust crate and assembles an `.xcframework` on EAS's macOS workers). This
profile hasn't been re-run since the three linking bugs below were fixed
(all verification since has happened via Tier 2's real-device profile
instead) — no reason to expect it behaves differently, since both share the
same `expo-module.config.json`/hook/podspec, but it's untested.

1. Create a free account at [expo.dev](https://expo.dev) if you don't have
   one, then `npm install -g eas-cli` and `eas login`.
2. From `app/`: `eas build --profile development-simulator --platform ios`.
   Runs entirely on Expo's macOS cloud workers — nothing more to install
   locally, no Apple account prompt.
3. Watch the build log for the `eas-build-pre-install` step (runs before
   `npm install`, building the `.xcframework` so it exists in time for
   `pod install` to find it — see `docs/threat-model.md` for why this used
   to be `eas-build-post-install`, which ran too late). Success here is the
   actual milestone — it's fine to stop at "the build completed" even
   without a Mac to install it on.

### Tier 2 — real device, needs a paid Apple account

1. Apple Developer Program membership (99 USD/year) — required by Apple to
   sign a build for a real iPhone, not something this project can avoid.
2. From `app/`: `eas build --profile development --platform ios` (the
   plain `development` profile, not `-simulator` — that one targets a real
   device and will prompt for Apple credentials during the build).
3. Once it succeeds, EAS gives you a link/QR code to install the dev client
   on your iPhone via TestFlight-style internal distribution.

Tier 2 has been run multiple times against a real Apple Developer account
and a real iPhone (2026-08-06, and again 2026-09-05 for notifications).
The first real install surfaced `Cannot find native module
'SignalNativeExpo'` at runtime, which turned out to be three separate
linking bugs, all now fixed, verified, and documented in
`docs/threat-model.md`'s "Native crypto module autolinking" section — the
module now loads cleanly on a real device, and the actual Signal Protocol
calls (register identity, establish a session, send and receive an
encrypted message) have since been exercised through it on iOS.

### Tier 3 — App Store distribution build, needed for TestFlight

**Before the first `production` build**, set the app's two environment
variables on EAS (they come from `app/.env` locally, which is gitignored, so
a cloud build has no other way to get them):

```
eas env:set --scope project --name EXPO_PUBLIC_SUPABASE_URL --value <url>   --visibility plaintext --environment production --type string
eas env:set --scope project --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value <key>   --visibility plaintext --environment production --type string
```

`plaintext` is correct for both: the Supabase URL and its publishable
(`sb_publishable_...`) key are embedded in any shipped client anyway, and
RLS — not key secrecy — is what protects the data. Skipping this produces a
build that crashes instantly on launch, because
`app/src/transport/supabaseClient.ts` throws at import time when they're
missing (found the hard way, 2026-09-04).

1. From `app/`: `eas build --profile production --platform ios`. Unlike
   Tier 2's `development` profile (a dev-client debug build, ad-hoc signed
   for one specific registered device), this is a real release build,
   signed for App Store distribution — the only kind TestFlight (even
   internal testing) accepts.
2. `eas submit --profile production --platform ios` uploads the resulting
   build to App Store Connect.
3. Can also be done entirely from the [expo.dev](https://expo.dev) website
   without a local terminal, once the project's GitHub repo is connected
   (Project settings → GitHub): the Builds page's "Build from GitHub"
   button takes a branch, platform, and build profile, and can optionally
   auto-submit on success.

First attempted 2026-08-07 and succeeded (`main @ 2f0295f`, 7m38s) after
finding and fixing two more real bugs specific to this profile/toolchain
combination: EAS's default build image predating Apple's Xcode-26 App
Store submission requirement (enforced since 2026-04-28), and two
Xcode-26-toolchain incompatibilities in third-party dependencies (`fmt`'s
C++20 `consteval` handling, `expo-localization`'s exhaustive-switch
requirement) — all documented in `docs/threat-model.md`'s "Native crypto
module autolinking" follow-ups.

Note for any build after notifications were added (2026-09-05): the first
`production` or `development` build that includes `expo-notifications`
must be run **interactively**. The app now needs the `aps-environment`
entitlement, and an existing provisioning profile predating that does not
carry the Push Notifications capability — a `--non-interactive` build
cannot change anything on the Apple Developer account, so it fails at the
Xcode step with "doesn't support the Push Notifications capability".
Running without that flag lets EAS regenerate the profile and create the
APNs key. Found the hard way, one wasted build.

## Regenerating the Kotlin/Swift bindings after a Rust API change

```
cd packages/signal-native/rust
cargo build --bin uniffi-bindgen --features cli

# Kotlin (Android)
cargo run --bin uniffi-bindgen --features cli -- generate \
  --library target/aarch64-linux-android/debug/libsignal_native.so \
  --language kotlin --out-dir ../kotlin-out
cp ../kotlin-out/uniffi/signal_native/signal_native.kt \
  ../../../app/modules/signal-native-expo/android/src/main/java/uniffi/signal_native/

# Swift (iOS) — the Windows-built .dll works fine here too; uniffi-bindgen
# only reads its embedded metadata, it doesn't need an iOS-specific artifact.
cargo run --bin uniffi-bindgen --features cli -- generate \
  --library target/debug/signal_native.dll \
  --language swift --out-dir ../swift-out
cp ../swift-out/signal_native.swift ../swift-out/signal_nativeFFI.h \
  ../../../app/modules/signal-native-expo/ios/generated/
```
Then update `SignalNativeExpoModule.kt` / `SignalNativeExpoModule.swift` and
`app/modules/signal-native-expo/src/*.ts` if the API surface changed.

## Cryptography Notice

This distribution includes cryptographic software. The country in which you
currently reside may have restrictions on the import, possession, use, and/or
re-export to another country, of encryption software. BEFORE using any
encryption software, please check your country's laws, regulations and
policies concerning the import, possession, or use, and re-export of
encryption software, to see if this is permitted. See
<https://www.wassenaar.org/> for more information.

The cryptography in this project is not implemented here: it is
[`signalapp/libsignal`](https://github.com/signalapp/libsignal)
(`libsignal-protocol`), used as a dependency — see
`packages/signal-native/`. That software is classified by the U.S.
Department of Commerce, Bureau of Industry and Security (BIS) as Export
Commodity Control Number (ECCN) 5D002.C.1.

This project's own source code is publicly available at
<https://github.com/Xeixos-corp/seixo>. The form and manner of this
distribution is intended to make it eligible for export under the License
Exception ENC Technology Software Unrestricted (TSU) exception (see the BIS
Export Administration Regulations, Section 740.13), for both object code and
source code — the same basis Signal itself relies on (see
[Signal-iOS's own cryptography notice](https://github.com/signalapp/Signal-iOS#cryptography-notice)).

**This exception is only valid while the source repository above is actually
public.** If this project is ever made private again, that basis no longer
applies, and `ITSAppUsesNonExemptEncryption` in `app/app.json` must be
revisited before any further App Store submission. See
`docs/threat-model.md` for the full history of how this was determined.

## License

Copyright (C) 2026 Bruno Rodrigues da Silva

Seixo is free software: you can redistribute it and/or modify it under the
terms of the GNU Affero General Public License as published by the Free
Software Foundation, version 3 of the License (AGPL-3.0-only). See
[`LICENSE`](LICENSE) for the full text.

This program is distributed in the hope that it will be useful, but WITHOUT
ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
FOR A PARTICULAR PURPOSE. See the GNU Affero General Public License for more
details.

**Why this licence.** Seixo's encryption is
[`signalapp/libsignal`](https://github.com/signalapp/libsignal) (Copyright
Signal Messenger, LLC), licensed under the AGPL-3.0. The app links it, and so
does the server-side demo account (compiled to WebAssembly in
`supabase/functions/demo-account`). A work that includes AGPL code has to be
offered, as a whole, under the same licence.

**Where the source is.** The complete source of the iPhone app, the Rust
crate, the database migrations and the Edge Functions, including the demo
account that people interact with over the network, is this repository:
<https://github.com/Xeixos-corp/seixo>.

Third-party components keep their own licences. Checked on 2026-11-20: the
app's direct dependencies are MIT or Apache-2.0, and the Rust dependencies are
MIT, Apache-2.0, BSD, ISC, Zlib, CC0, MPL-2.0 or dual-licensed under these,
all compatible with the AGPL-3.0. `app/LICENSE` is the MIT licence of the Expo
template the app was started from, and applies only to that template code.
