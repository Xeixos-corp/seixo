//! A certificate signed by this crate, used by the app's own Signal module
//! (`signal_native`) to seal a message, and opened by another instance of it.
//! If this passes, phones accept what the Edge Function issues.

use signal_native::SignalDevice;
use signal_native::sealed::{generate_key_pair, issue_server_certificate};
use sender_certificate::issue_certificate;

const ALICE: &str = "aaaaaaaa-0000-4000-8000-000000000001";
const BOB: &str = "bbbbbbbb-0000-4000-8000-000000000002";

fn device(id: &str) -> std::sync::Arc<SignalDevice> {
    let dir = std::env::temp_dir().join(format!("sender-cert-{id}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    SignalDevice::new(id.to_string(), 1, vec![7; 32], dir.to_string_lossy().into_owned()).unwrap()
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as u64
}

#[test]
fn a_certificate_from_this_crate_seals_and_opens_on_phones() {
    let root = generate_key_pair();
    let server = generate_key_pair();
    let server_certificate = issue_server_certificate(1, &server.public_base64, &root.private_base64).unwrap();

    let (alice, bob) = (device(ALICE), device(BOB));
    let bundle = bob.generate_prekey_bundle(1, 1, 1).unwrap();
    alice.establish_session(BOB.to_string(), 1, bundle).unwrap();

    let certificate = issue_certificate(
        ALICE,
        &alice.identity_public_key_base64(),
        now_ms() + 24 * 3600 * 1000,
        &server_certificate,
        &server.private_base64,
    )
    .unwrap();

    let sealed = alice
        .sealed_encrypt(BOB.to_string(), 1, "certificado do servidor".to_string(), certificate)
        .unwrap();
    let opened = bob.sealed_decrypt(sealed, vec![root.public_base64.clone()], now_ms()).unwrap();
    assert_eq!(opened.sender_user_id, ALICE);
    assert_eq!(opened.plaintext, "certificado do servidor");
}

#[test]
fn mismatched_secrets_are_refused_before_signing() {
    let root = generate_key_pair();
    let server = generate_key_pair();
    let other = generate_key_pair();
    let server_certificate = issue_server_certificate(1, &server.public_base64, &root.private_base64).unwrap();
    let alice = device("aaaaaaaa-0000-4000-8000-00000000000a");

    let refused = issue_certificate(
        ALICE,
        &alice.identity_public_key_base64(),
        now_ms() + 1000,
        &server_certificate,
        &other.private_base64,
    )
    .unwrap_err();
    assert!(refused.to_string().contains("does not match"), "{refused}");
}

#[test]
fn only_account_ids_are_certified() {
    let root = generate_key_pair();
    let server = generate_key_pair();
    let server_certificate = issue_server_certificate(1, &server.public_base64, &root.private_base64).unwrap();
    let alice = device("aaaaaaaa-0000-4000-8000-00000000000b");
    for bad in ["", "alice", "aaaaaaaa-0000-4000-8000-00000000000Z", "' or 1=1 --"] {
        assert!(issue_certificate(
            bad,
            &alice.identity_public_key_base64(),
            now_ms() + 1000,
            &server_certificate,
            &server.private_base64,
        )
        .is_err());
    }
}
