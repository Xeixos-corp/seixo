// Issues the logged-in account's sealed sender certificate (Seixo 2.0,
// docs/seixo-2.0.md, 3.3): "account X has identity key K until T", signed by
// the server key, which the offline trust root vouches for. A phone attaches
// it, inside the encryption, to every sealed message it sends; the recipient
// checks it and so knows the sender, while the server that stored the
// message does not.
//
// The identity key is read from the database, never taken from the request.
// That is the guarantee: a certificate can only say what every phone could
// already look up in `identities`, so it adds no trust that did not exist.
//
// A restricted (suspended) account gets no certificate. Certificates last 24
// hours (decision D1), so within a day a suspended account can send nothing
// sealed, and `deliver_identified` already refuses it.
//
// What this function learns, and does not keep: that the account asked for
// a certificate, which every phone does about once a day while it is in use.
// Nothing is written to the database. The hosting platform logs the request,
// as it logs every request (see the privacy policy).
//
// Secrets (set in the Supabase dashboard, never in this repository; made
// with `seixo-certificates server-certificate` on Bruno's machine):
//   SEALED_SERVER_CERTIFICATE  the server certificate, base64
//   SEALED_SERVER_PRIVATE_KEY  the server key's private half, base64

import { createClient } from "jsr:@supabase/supabase-js@2";
import { initSync, issue } from "./sender_certificate.js";
import { WASM_BASE64, WASM_SHA256 } from "./wasm.ts";

const LIFETIME_MS = 24 * 60 * 60 * 1000;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let ready: Promise<void> | null = null;

/** Loads the WebAssembly once per warm instance, after checking its bytes. */
function load(): Promise<void> {
  ready ??= (async () => {
    const bytes = Uint8Array.from(atob(WASM_BASE64), (c) => c.charCodeAt(0));
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const hex = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
    if (hex !== WASM_SHA256) throw new Error("embedded WebAssembly does not match its hash");
    initSync({ module: bytes });
  })();
  return ready;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json(405, { error: "method not allowed" });
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json(401, { error: "missing authorization header" });

  const serverCertificate = Deno.env.get("SEALED_SERVER_CERTIFICATE");
  const serverPrivateKey = Deno.env.get("SEALED_SERVER_PRIVATE_KEY");
  if (!serverCertificate || !serverPrivateKey) {
    // Before the secrets exist the function says so plainly, and the app
    // keeps sending identified.
    return json(503, { error: "not configured" });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  // The account is who its own session says, never a field in the body.
  const callerClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: userData, error: userError } = await callerClient.auth.getUser();
  if (userError || !userData.user) return json(401, { error: "invalid session" });
  const userId = userData.user.id;

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const [{ data: identity, error: identityError }, { data: restriction, error: restrictionError }] =
    await Promise.all([
      admin.from("identities").select("identity_public_key").eq("user_id", userId).maybeSingle(),
      admin.from("account_restrictions").select("user_id").eq("user_id", userId).maybeSingle(),
    ]);
  if (identityError || restrictionError) return json(500, { error: "lookup failed" });
  if (!identity) return json(404, { error: "no identity" });
  if (restriction) return json(403, { error: "account_restricted" });

  const expiresAtMs = Date.now() + LIFETIME_MS;
  try {
    await load();
    const certificate = issue(
      userId,
      identity.identity_public_key as string,
      expiresAtMs,
      serverCertificate,
      serverPrivateKey,
    );
    return json(200, { certificate, expires_at_ms: expiresAtMs });
  } catch (error) {
    // The message names which input was wrong, never its value.
    console.error("could not issue", error instanceof Error ? error.message : "unknown");
    return json(500, { error: "could not issue" });
  }
});
