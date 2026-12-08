# sender-certificate

Signs sealed sender certificates for Seixo 2.0 (`docs/seixo-2.0.md`, 3.3),
compiled to WebAssembly for the Edge Function `supabase/functions/sender-certificate`.
It is the only code on the server that signs anything, so it is kept small
and apart from the demo account.

## Test

```bash
cargo test --release
```

The interop test seals a message with the app's own module (`signal_native`)
using a certificate from this crate, and opens it with another instance.

## Build

```bash
cargo build --release --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir pkg --no-typescript target/wasm32-unknown-unknown/release/sender_certificate.wasm
```

Then copy `pkg/sender_certificate.js` to the function's folder and regenerate
`wasm.ts` (the WebAssembly as base64 with its SHA-256; the function checks the
hash before loading). Embedded rather than fetched from GitHub as the demo
account does, so the function that holds the server key depends on nothing
outside its own deployment.

## End-to-end check of the live function

With a certificate the live function returned (from the app's logs or a test
call), on the machine that has the trust root's public half:

```bash
cargo run --bin seixo-certificates -- check <trust-root-public> < certificate.txt
```
