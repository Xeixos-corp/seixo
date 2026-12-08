//! Signs sealed sender certificates (docs/seixo-2.0.md, 3.3): "account X has
//! identity key K until T". Everything here is libsignal's own code; this
//! file only decodes the inputs and refuses the mistakes that would
//! otherwise produce certificates every phone rejects.
//!
//! The Edge Function that calls this must pass the identity key **read from
//! the database** for the logged-in account, never one taken from the
//! request. That is the whole guarantee a certificate gives.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use libsignal_protocol::{DeviceId, PrivateKey, PublicKey, SenderCertificate, ServerCertificate, Timestamp};
use rand::TryRngCore as _;
use wasm_bindgen::prelude::*;

/// Seixo has one device per account.
const DEVICE_ID: u8 = 1;

#[derive(Debug)]
pub struct Error(String);

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

fn error(message: impl Into<String>) -> Error {
    Error(message.into())
}

fn decode(label: &str, base64: &str) -> Result<Vec<u8>, Error> {
    BASE64
        .decode(base64.trim())
        .map_err(|_| error(format!("{label} is not base64")))
}

/// The certificate, base64. Plain Rust so the interop test calls exactly
/// what the WebAssembly export below calls.
pub fn issue_certificate(
    sender_user_id: &str,
    identity_key_base64: &str,
    expires_at_ms: u64,
    server_certificate_base64: &str,
    server_private_base64: &str,
) -> Result<String, Error> {
    // Account ids are UUIDs. Anything else here means the caller passed the
    // wrong value, and a certificate for it would name nobody.
    let looks_like_uuid = sender_user_id.len() == 36
        && sender_user_id
            .chars()
            .all(|c| c.is_ascii_hexdigit() || c == '-');
    if !looks_like_uuid {
        return Err(error("sender id is not an account id"));
    }

    let identity_key = PublicKey::deserialize(&decode("identity key", identity_key_base64)?)
        .map_err(|_| error("identity key is not a public key"))?;
    let server_certificate =
        ServerCertificate::deserialize(&decode("server certificate", server_certificate_base64)?)
            .map_err(|_| error("server certificate does not parse"))?;
    let server_private = PrivateKey::deserialize(&decode("server key", server_private_base64)?)
        .map_err(|_| error("server key is not a private key"))?;

    // The two secrets must belong together. If they do not (one rotated and
    // not the other), every certificate signed would fail on every phone,
    // and the only symptom would be sealed messages silently refused.
    let server_public = server_private
        .public_key()
        .map_err(|_| error("server key is not a private key"))?;
    let certified_public = server_certificate
        .public_key()
        .map_err(|_| error("server certificate does not parse"))?;
    if server_public != certified_public {
        return Err(error("server key does not match the server certificate"));
    }

    let mut rng = rand::rngs::OsRng.unwrap_err();
    let certificate = SenderCertificate::new(
        sender_user_id.to_string(),
        None,
        identity_key,
        DeviceId::new(DEVICE_ID).map_err(|_| error("bad device id"))?,
        Timestamp::from_epoch_millis(expires_at_ms),
        server_certificate,
        &server_private,
        &mut rng,
    )
    .map_err(|e| error(format!("could not sign: {e}")))?;

    Ok(BASE64.encode(
        certificate
            .serialized()
            .map_err(|e| error(format!("could not serialise: {e}")))?,
    ))
}

/// For the Edge Function. `expires_at_ms` is a JavaScript number: millisecond
/// timestamps fit in one exactly for the next quarter of a million years.
#[wasm_bindgen]
pub fn issue(
    sender_user_id: &str,
    identity_key_base64: &str,
    expires_at_ms: f64,
    server_certificate_base64: &str,
    server_private_base64: &str,
) -> Result<String, JsError> {
    if !(expires_at_ms.is_finite() && expires_at_ms > 0.0) {
        return Err(JsError::new("bad expiry"));
    }
    issue_certificate(
        sender_user_id,
        identity_key_base64,
        expires_at_ms as u64,
        server_certificate_base64,
        server_private_base64,
    )
    .map_err(|e| JsError::new(&e.0))
}
