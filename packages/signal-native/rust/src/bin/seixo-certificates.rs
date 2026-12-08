//! The offline half of sealed sender (docs/seixo-2.0.md, 3.3). Run on Bruno's
//! machine only, never on a server.
//!
//!   cargo run --bin seixo-certificates -- trust-root
//!       Makes the trust root. The public half goes into the app; the private
//!       half goes into the password manager and nowhere else.
//!
//!   cargo run --bin seixo-certificates -- server-certificate <key-id>
//!       Makes a server key and has the trust root vouch for it. Reads the
//!       trust root's private half from standard input, so it never lands in
//!       shell history or a process listing. The server key's private half and
//!       its certificate become Supabase secrets for the `sender-certificate`
//!       Edge Function.
//!
//!   cargo run --bin seixo-certificates -- check <trust-root-public>
//!       Reads a sender certificate from standard input and says whether the
//!       app would accept it, and for whom and until when.
//!
//! Private keys are only ever printed to this terminal. Nothing is written to
//! disk, so there is no file to forget about.

use std::io::Read as _;

use signal_native::sealed::{generate_key_pair, issue_server_certificate};

fn usage() -> ! {
    eprintln!("usage:\n  seixo-certificates trust-root\n  seixo-certificates server-certificate <key-id>   (trust root private key on stdin)");
    std::process::exit(2);
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("trust-root") => {
            let pair = generate_key_pair();
            println!("TRUST ROOT");
            println!("public  (goes in the app):            {}", pair.public_base64);
            println!("private (password manager, only):     {}", pair.private_base64);
        }
        Some("server-certificate") => {
            let key_id: u32 = args
                .get(1)
                .and_then(|id| id.parse().ok())
                .unwrap_or_else(|| usage());
            // libsignal refuses this id outright (it is Signal's own revoked
            // key), so a certificate made with it would never validate.
            if key_id == 0xDEADC357 {
                eprintln!("key id {key_id} is revoked inside libsignal; pick another");
                std::process::exit(2);
            }
            let mut trust_root_private = String::new();
            std::io::stdin()
                .read_to_string(&mut trust_root_private)
                .expect("could not read the trust root from standard input");

            let server = generate_key_pair();
            let certificate =
                issue_server_certificate(key_id, &server.public_base64, trust_root_private.trim())
                    .unwrap_or_else(|e| {
                        eprintln!("could not sign: {e}");
                        std::process::exit(1);
                    });
            println!("SERVER KEY {key_id}");
            println!("certificate (Supabase secret):        {certificate}");
            println!("private     (Supabase secret):        {}", server.private_base64);
        }
        Some("check") => {
            // Checks a sender certificate the live function issued, against
            // the trust root the app carries: the end-to-end proof that the
            // secrets in Supabase are the right ones.
            let root_public = args.get(1).unwrap_or_else(|| usage());
            let mut certificate = String::new();
            std::io::stdin()
                .read_to_string(&mut certificate)
                .expect("could not read the certificate from standard input");
            match signal_native::sealed::check_sender_certificate(certificate.trim(), root_public) {
                Ok(summary) => println!("{summary}"),
                Err(e) => {
                    eprintln!("NOT VALID: {e}");
                    std::process::exit(1);
                }
            }
        }
        _ => usage(),
    }
}
