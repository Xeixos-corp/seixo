//! Sealed sender (Seixo 2.0, docs/seixo-2.0.md section 3).
//!
//! Thin wrappers around libsignal's own sealed sender v1, nothing more. The
//! outer envelope is encrypted to the recipient's identity key and carries a
//! `SenderCertificate` ("account X has identity key K until T", signed by a
//! server key that is itself signed by an offline trust root). The server
//! that stores and delivers the result cannot read who sent it.
//!
//! Why certificates at all: without one, the first message from someone new
//! is a PreKey message whose identity key the recipient accepts on first use,
//! so anyone could claim to be any account. libsignal binds the outer
//! envelope's static key to the certificate's key and refuses a mismatch
//! ("sender certificate key does not match message key"), and the
//! certificate binds that key to the account id.
//!
//! The issuing half (trust root, server certificate, sender certificate) is
//! here too, as plain Rust rather than exported to the app: the app never
//! signs anything. It is used by the offline tool in `src/bin/` and by the
//! tests, and is what the `sender-certificate` Edge Function will run.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use libsignal_protocol::{
    DeviceId, KeyPair, PrivateKey, PublicKey, SenderCertificate, ServerCertificate, Timestamp,
    sealed_sender_decrypt, sealed_sender_encrypt,
};
use rand::TryRngCore as _;

use crate::{SignalDevice, SignalNativeError, b64_decode, b64_encode, blocking_runtime, make_address};

/// Server certificate ids that must no longer be accepted, on top of the one
/// libsignal itself refuses. Empty: no server key has ever leaked. If one
/// does, its id goes here, a new server certificate is signed with the trust
/// root, and the announcements card asks everyone to update.
const REVOKED_SERVER_KEY_IDS: &[u32] = &[];

/// What a recipient learns from a sealed message once it is open.
#[derive(uniffi::Record, Debug)]
pub struct SealedMessage {
    pub sender_user_id: String,
    pub sender_device_id: u32,
    pub plaintext: String,
}

/// What the app needs to know about its own certificate: whose it is (to
/// notice one left over from another account) and when to ask for a new one.
#[derive(uniffi::Record, Debug)]
pub struct SenderCertificateInfo {
    pub user_id: String,
    pub device_id: u32,
    pub expires_at_ms: u64,
    pub server_key_id: u32,
}

fn protocol_error(message: impl Into<String>) -> SignalNativeError {
    SignalNativeError::Protocol(message.into())
}

fn parse_sender_certificate(base64: &str) -> Result<SenderCertificate, SignalNativeError> {
    Ok(SenderCertificate::deserialize(&b64_decode(base64.trim())?)?)
}

fn parse_public_key(base64: &str) -> Result<PublicKey, SignalNativeError> {
    PublicKey::deserialize(&b64_decode(base64.trim())?).map_err(|e| protocol_error(e.to_string()))
}

fn parse_private_key(base64: &str) -> Result<PrivateKey, SignalNativeError> {
    PrivateKey::deserialize(&b64_decode(base64.trim())?).map_err(|e| protocol_error(e.to_string()))
}

/// Reads a certificate without validating it: for the sender's own use only
/// (renewal timing). A recipient never trusts this; `sealed_decrypt` does the
/// validation.
#[uniffi::export]
pub fn sender_certificate_info(
    certificate_base64: String,
) -> Result<SenderCertificateInfo, SignalNativeError> {
    let certificate = parse_sender_certificate(&certificate_base64)?;
    Ok(SenderCertificateInfo {
        user_id: certificate.sender_uuid()?.to_string(),
        device_id: u32::from(certificate.sender_device_id()?),
        expires_at_ms: certificate.expiration()?.epoch_millis(),
        server_key_id: certificate.signer()?.key_id()?,
    })
}

#[uniffi::export]
impl SignalDevice {
    /// Encrypts `plaintext` for a peer exactly as `encrypt` does, then seals
    /// it with this device's sender certificate. Returns base64 bytes for the
    /// recipient's mailbox.
    ///
    /// Refuses a certificate that is not this device's own -- another
    /// account's left behind after a restore, or one issued for an old
    /// identity key. Sending with it would only produce messages every
    /// recipient rejects, and the failure would show up on their phones, not
    /// here.
    pub fn sealed_encrypt(
        &self,
        remote_user_id: String,
        remote_device_id: u32,
        plaintext: String,
        sender_certificate_base64: String,
    ) -> Result<String, SignalNativeError> {
        let certificate = parse_sender_certificate(&sender_certificate_base64)?;
        if certificate.sender_uuid()? != self.address.name()
            || certificate.sender_device_id()? != self.address.device_id()
        {
            return Err(protocol_error("sender certificate belongs to another account or device"));
        }
        if certificate.key()? != *self.identity_key_pair.public_key() {
            return Err(protocol_error("sender certificate was issued for another identity key"));
        }

        blocking_runtime().block_on(async {
            let remote_address = make_address(&remote_user_id, remote_device_id)?;
            let mut rng = rand::rngs::OsRng.unwrap_err();
            let mut store = self.store.lock().expect("store mutex poisoned");
            let crate::store::PersistentSignalProtocolStore {
                session_store,
                identity_store,
                ..
            } = &mut *store;

            let sealed = sealed_sender_encrypt(
                &remote_address,
                &certificate,
                plaintext.as_bytes(),
                session_store,
                identity_store,
                std::time::SystemTime::now(),
                &mut rng,
            )
            .await?;
            Ok(b64_encode(sealed))
        })
    }

    /// Opens a sealed message, checks its sender certificate, and decrypts
    /// the message inside with that sender's session.
    ///
    /// `received_at_ms` must be when the **server** accepted the message
    /// (the mailbox row's `created_at`), not the time now. Certificates last a
    /// day; a phone that stays off for three days must still be able to read
    /// what was sent to it on the first, and what matters is that the
    /// certificate was valid when the message was handed over. Signal does
    /// the same with its envelope's server timestamp.
    ///
    /// `trust_roots_base64` is a list so a new trust root can be introduced
    /// alongside the old one. libsignal checks all of them, without revealing
    /// which matched.
    pub fn sealed_decrypt(
        &self,
        sealed_base64: String,
        trust_roots_base64: Vec<String>,
        received_at_ms: u64,
    ) -> Result<SealedMessage, SignalNativeError> {
        let bytes = b64_decode(sealed_base64.trim())?;
        let trust_roots = trust_roots_base64
            .iter()
            .map(|root| parse_public_key(root))
            .collect::<Result<Vec<_>, _>>()?;
        if trust_roots.is_empty() {
            return Err(protocol_error("no trust root given"));
        }

        blocking_runtime().block_on(async {
            let mut store = self.store.lock().expect("store mutex poisoned");
            let crate::store::PersistentSignalProtocolStore {
                session_store,
                identity_store,
                pre_key_store,
                signed_pre_key_store,
                kyber_pre_key_store,
                ..
            } = &mut *store;

            // libsignal's sealed_sender_decrypt takes a single trust root. Its
            // first step only opens the envelope, so it is run here first to
            // check the certificate against every root and our revocation
            // list, before any session state is touched.
            let usmc =
                libsignal_protocol::sealed_sender_decrypt_to_usmc(&bytes, &*identity_store).await?;
            let certificate = usmc.sender()?;
            let received_at = Timestamp::from_epoch_millis(received_at_ms);
            if REVOKED_SERVER_KEY_IDS.contains(&certificate.signer()?.key_id()?) {
                return Err(protocol_error("sender certificate signed by a revoked server key"));
            }
            if !certificate.validate_with_trust_roots(&trust_roots.iter().collect::<Vec<&PublicKey>>(), received_at)? {
                return Err(protocol_error("sender certificate is not valid"));
            }
            // The root that signed it, so the full decrypt below repeats the
            // check against exactly that one.
            let signer = certificate.signer()?;
            let root = trust_roots
                .iter()
                .find(|root| signer.validate(root).unwrap_or(false))
                .ok_or_else(|| protocol_error("sender certificate is not valid"))?;

            let result = sealed_sender_decrypt(
                &bytes,
                root,
                received_at,
                None,
                self.address.name().to_string(),
                self.address.device_id(),
                identity_store,
                session_store,
                pre_key_store,
                signed_pre_key_store,
                kyber_pre_key_store,
            )
            .await?;

            Ok(SealedMessage {
                sender_user_id: result.sender_uuid()?.to_string(),
                sender_device_id: u32::from(result.device_id()?),
                plaintext: String::from_utf8(result.message()?.to_vec())
                    .map_err(|_| SignalNativeError::Utf8)?,
            })
        })
    }
}

// ---------------------------------------------------------------------------
// Issuing. Never called by the app.
// ---------------------------------------------------------------------------

/// A key pair as base64 (libsignal's own serialisation). Used for the trust
/// root and for the server key.
pub struct IssuedKeyPair {
    pub public_base64: String,
    pub private_base64: String,
}

pub fn generate_key_pair() -> IssuedKeyPair {
    let mut rng = rand::rngs::OsRng.unwrap_err();
    let pair = KeyPair::generate(&mut rng);
    IssuedKeyPair {
        public_base64: b64_encode(pair.public_key.serialize()),
        private_base64: BASE64.encode(pair.private_key.serialize()),
    }
}

/// The trust root vouching for a server key. Made once per server key, on
/// Bruno's machine, with the trust root's private half that never goes
/// anywhere else.
pub fn issue_server_certificate(
    key_id: u32,
    server_public_base64: &str,
    trust_root_private_base64: &str,
) -> Result<String, SignalNativeError> {
    let mut rng = rand::rngs::OsRng.unwrap_err();
    let certificate = ServerCertificate::new(
        key_id,
        parse_public_key(server_public_base64)?,
        &parse_private_key(trust_root_private_base64)?,
        &mut rng,
    )?;
    Ok(b64_encode(certificate.serialized()?))
}

/// The server vouching for one account's identity key until `expires_at_ms`.
/// The caller (the Edge Function) must take the identity key from the
/// database, never from the request: that is the whole guarantee.
pub fn issue_sender_certificate(
    sender_user_id: &str,
    sender_device_id: u32,
    identity_key_base64: &str,
    expires_at_ms: u64,
    server_certificate_base64: &str,
    server_private_base64: &str,
) -> Result<String, SignalNativeError> {
    let mut rng = rand::rngs::OsRng.unwrap_err();
    let device_id: DeviceId = sender_device_id
        .try_into()
        .map_err(|_| SignalNativeError::InvalidDeviceId(sender_device_id))?;
    let certificate = SenderCertificate::new(
        sender_user_id.to_string(),
        None,
        parse_public_key(identity_key_base64)?,
        device_id,
        Timestamp::from_epoch_millis(expires_at_ms),
        ServerCertificate::deserialize(&b64_decode(server_certificate_base64.trim())?)?,
        &parse_private_key(server_private_base64)?,
        &mut rng,
    )?;
    Ok(b64_encode(certificate.serialized()?))
}

/// One line saying whether a sender certificate would be accepted under this
/// trust root now, and for whom and until when. For the offline tool's
/// `check`, after the live function's secrets are set.
pub fn check_sender_certificate(
    certificate_base64: &str,
    trust_root_public_base64: &str,
) -> Result<String, SignalNativeError> {
    let certificate = parse_sender_certificate(certificate_base64)?;
    let root = parse_public_key(trust_root_public_base64)?;
    let key_id = certificate.signer()?.key_id()?;
    if REVOKED_SERVER_KEY_IDS.contains(&key_id) {
        return Err(protocol_error(format!("server key {key_id} is revoked")));
    }
    if !certificate.validate(&root, crate::now_timestamp())? {
        return Err(protocol_error(
            "not signed under this trust root, or already expired",
        ));
    }
    Ok(format!(
        "VALID: account {} device {}, server key {}, expires at {} ms",
        certificate.sender_uuid()?,
        u32::from(certificate.sender_device_id()?),
        key_id,
        certificate.expiration()?.epoch_millis()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::SignalDevice;

    fn temp_storage_dir(label: &str) -> String {
        let mut rng = rand::rngs::OsRng.unwrap_err();
        let suffix: u64 = rand::Rng::random(&mut rng);
        let dir = std::env::temp_dir().join(format!("signal-native-sealed-{label}-{suffix:x}"));
        std::fs::create_dir_all(&dir).expect("failed to create temp test dir");
        dir.to_string_lossy().into_owned()
    }

    fn device(name: &str) -> std::sync::Arc<SignalDevice> {
        SignalDevice::new(name.to_string(), 1, vec![0x42; 32], temp_storage_dir(name)).unwrap()
    }

    fn now_ms() -> u64 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis() as u64
    }

    const HOUR: u64 = 60 * 60 * 1000;

    /// A trust root, one server key vouched for by it, and a way to issue
    /// sender certificates: what production will have, made in memory.
    struct Authority {
        root_public: String,
        server_certificate: String,
        server_private: String,
    }

    impl Authority {
        fn new() -> Self {
            let root = generate_key_pair();
            let server = generate_key_pair();
            let server_certificate =
                issue_server_certificate(1, &server.public_base64, &root.private_base64).unwrap();
            Authority {
                root_public: root.public_base64,
                server_certificate,
                server_private: server.private_base64,
            }
        }

        fn certify(&self, device: &SignalDevice, user_id: &str, expires_at_ms: u64) -> String {
            issue_sender_certificate(
                user_id,
                1,
                &device.identity_public_key_base64(),
                expires_at_ms,
                &self.server_certificate,
                &self.server_private,
            )
            .unwrap()
        }
    }

    /// Alice has fetched Bob's bundle, as she would from the server.
    fn alice_knows_bob(alice: &SignalDevice, bob: &SignalDevice) {
        let bundle = bob.generate_prekey_bundle(1, 1, 1).unwrap();
        alice.establish_session("bob".to_string(), 1, bundle).unwrap();
    }

    /// The point of the whole thing: a first message (PreKey) and a reply,
    /// both sealed, and each recipient learns the sender only from inside.
    #[test]
    fn sealed_round_trip_first_message_and_reply() {
        let authority = Authority::new();
        let (alice, bob) = (device("alice"), device("bob"));
        alice_knows_bob(&alice, &bob);

        let alice_cert = authority.certify(&alice, "alice", now_ms() + 24 * HOUR);
        let sealed = alice
            .sealed_encrypt("bob".to_string(), 1, "olá, Bob".to_string(), alice_cert)
            .unwrap();
        let opened = bob
            .sealed_decrypt(sealed, vec![authority.root_public.clone()], now_ms())
            .unwrap();
        assert_eq!(opened.sender_user_id, "alice");
        assert_eq!(opened.sender_device_id, 1);
        assert_eq!(opened.plaintext, "olá, Bob");

        let bob_cert = authority.certify(&bob, "bob", now_ms() + 24 * HOUR);
        let reply = bob
            .sealed_encrypt("alice".to_string(), 1, "olá, Alice".to_string(), bob_cert)
            .unwrap();
        let opened = alice
            .sealed_decrypt(reply, vec![authority.root_public.clone()], now_ms())
            .unwrap();
        assert_eq!(opened.sender_user_id, "bob");
        assert_eq!(opened.plaintext, "olá, Alice");
    }

    /// Sealed and ordinary messages share one session: a conversation that
    /// started before 2.0 continues sealed, and back, during the transition.
    #[test]
    fn sealed_and_ordinary_messages_share_the_session() {
        let authority = Authority::new();
        let (alice, bob) = (device("alice"), device("bob"));
        alice_knows_bob(&alice, &bob);

        let ordinary = alice.encrypt("bob".to_string(), 1, "antes".to_string()).unwrap();
        assert_eq!(bob.decrypt("alice".to_string(), 1, ordinary).unwrap(), "antes");

        let cert = authority.certify(&alice, "alice", now_ms() + HOUR);
        let sealed = alice
            .sealed_encrypt("bob".to_string(), 1, "depois".to_string(), cert)
            .unwrap();
        let opened = bob
            .sealed_decrypt(sealed, vec![authority.root_public.clone()], now_ms())
            .unwrap();
        assert_eq!(opened.plaintext, "depois");

        let back = bob.encrypt("alice".to_string(), 1, "e de volta".to_string()).unwrap();
        assert_eq!(alice.decrypt("bob".to_string(), 1, back).unwrap(), "e de volta");
    }

    /// A certificate from any authority other than ours is refused, even if
    /// everything else about the message is right.
    #[test]
    fn certificate_from_another_trust_root_is_refused() {
        let ours = Authority::new();
        let theirs = Authority::new();
        let (alice, bob) = (device("alice"), device("bob"));
        alice_knows_bob(&alice, &bob);

        let cert = theirs.certify(&alice, "alice", now_ms() + HOUR);
        let sealed = alice
            .sealed_encrypt("bob".to_string(), 1, "x".to_string(), cert)
            .unwrap();
        assert!(bob.sealed_decrypt(sealed, vec![ours.root_public.clone()], now_ms()).is_err());
    }

    /// A list of roots accepts a certificate from any of them: how a new
    /// trust root can be introduced without breaking the old one.
    #[test]
    fn any_listed_trust_root_is_accepted() {
        let old = Authority::new();
        let new = Authority::new();
        let (alice, bob) = (device("alice"), device("bob"));
        alice_knows_bob(&alice, &bob);

        let cert = new.certify(&alice, "alice", now_ms() + HOUR);
        let sealed = alice
            .sealed_encrypt("bob".to_string(), 1, "x".to_string(), cert)
            .unwrap();
        let opened = bob
            .sealed_decrypt(sealed, vec![old.root_public.clone(), new.root_public.clone()], now_ms())
            .unwrap();
        assert_eq!(opened.sender_user_id, "alice");
    }

    /// The forgery certificates exist to stop. Mallory holds a genuine
    /// certificate for Alice (say, copied from a message) and seals with her
    /// own identity, claiming to be Alice. libsignal binds the envelope's key
    /// to the certificate's and refuses.
    #[test]
    fn someone_else_using_alices_certificate_is_refused() {
        let authority = Authority::new();
        let (alice, bob, mallory) = (device("alice"), device("bob"), device("mallory"));
        let alice_cert = authority.certify(&alice, "alice", now_ms() + HOUR);

        let bundle = bob.generate_prekey_bundle(1, 1, 1).unwrap();
        mallory.establish_session("bob".to_string(), 1, bundle).unwrap();

        // Our own wrapper will not even try...
        assert!(mallory
            .sealed_encrypt("bob".to_string(), 1, "sou a Alice".to_string(), alice_cert.clone())
            .is_err());

        // ...so go straight to libsignal, as a modified app would.
        let forged = blocking_runtime().block_on(async {
            let mut rng = rand::rngs::OsRng.unwrap_err();
            let mut store = mallory.store.lock().unwrap();
            let crate::store::PersistentSignalProtocolStore {
                session_store,
                identity_store,
                ..
            } = &mut *store;
            sealed_sender_encrypt(
                &make_address("bob", 1).unwrap(),
                &parse_sender_certificate(&alice_cert).unwrap(),
                "sou a Alice".as_bytes(),
                session_store,
                identity_store,
                std::time::SystemTime::now(),
                &mut rng,
            )
            .await
        });
        // libsignal seals it without complaint: the sending side cannot know
        // the certificate is not Mallory's. The refusal has to happen at Bob's.
        let forged = forged.expect("libsignal seals a forged message; Bob must be the one to refuse it");
        let refused = bob
            .sealed_decrypt(b64_encode(forged), vec![authority.root_public.clone()], now_ms())
            .expect_err("a message sealed by Mallory with Alice's certificate was accepted");
        assert!(
            refused.to_string().contains("does not match"),
            "refused for the wrong reason: {refused}"
        );
    }

    /// Certificates are checked against when the server received the
    /// message, not when the phone opens it: someone who was away for days
    /// still reads what was sent while the certificate was good.
    #[test]
    fn expiry_is_judged_at_delivery_time() {
        let authority = Authority::new();
        let (alice, bob) = (device("alice"), device("bob"));
        alice_knows_bob(&alice, &bob);

        // Expired an hour ago, but the message reached the server two hours ago.
        let expired_now = authority.certify(&alice, "alice", now_ms() - HOUR);
        let sealed = alice
            .sealed_encrypt("bob".to_string(), 1, "enviada a tempo".to_string(), expired_now.clone())
            .unwrap();
        let opened = bob
            .sealed_decrypt(sealed, vec![authority.root_public.clone()], now_ms() - 2 * HOUR)
            .unwrap();
        assert_eq!(opened.plaintext, "enviada a tempo");

        // The same certificate on a message received after it expired is refused.
        let late = alice
            .sealed_encrypt("bob".to_string(), 1, "tarde".to_string(), expired_now)
            .unwrap();
        assert!(bob
            .sealed_decrypt(late, vec![authority.root_public.clone()], now_ms())
            .is_err());
    }

    /// The sender's own guard: a certificate for another account, or for an
    /// identity key this device no longer has, is refused before sending.
    #[test]
    fn sending_with_a_certificate_that_is_not_ours_is_refused() {
        let authority = Authority::new();
        let (alice, bob) = (device("alice"), device("bob"));
        alice_knows_bob(&alice, &bob);

        let bobs = authority.certify(&bob, "bob", now_ms() + HOUR);
        assert!(alice
            .sealed_encrypt("bob".to_string(), 1, "x".to_string(), bobs)
            .is_err());

        // Right account id, wrong key: what a certificate from before a
        // reinstall would look like.
        let other = device("alice-old");
        let stale = authority.certify(&other, "alice", now_ms() + HOUR);
        assert!(alice
            .sealed_encrypt("bob".to_string(), 1, "x".to_string(), stale)
            .is_err());
    }

    #[test]
    fn certificate_info_reads_owner_and_expiry() {
        let authority = Authority::new();
        let alice = device("alice");
        let expires = now_ms() + 24 * HOUR;
        let info = sender_certificate_info(authority.certify(&alice, "alice", expires)).unwrap();
        assert_eq!(info.user_id, "alice");
        assert_eq!(info.device_id, 1);
        assert_eq!(info.expires_at_ms, expires);
        assert_eq!(info.server_key_id, 1);
    }

    /// A sealed message is unreadable to anyone but its recipient, including
    /// a third device holding valid certificates of its own.
    #[test]
    fn only_the_recipient_can_open_it() {
        let authority = Authority::new();
        let (alice, bob, eve) = (device("alice"), device("bob"), device("eve"));
        alice_knows_bob(&alice, &bob);
        let cert = authority.certify(&alice, "alice", now_ms() + HOUR);
        let sealed = alice
            .sealed_encrypt("bob".to_string(), 1, "só para o Bob".to_string(), cert)
            .unwrap();
        assert!(eve
            .sealed_decrypt(sealed, vec![authority.root_public.clone()], now_ms())
            .is_err());
    }
}
