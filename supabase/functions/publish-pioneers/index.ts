// Stores the list of Pioneiro badges (2.1.0), and hands it back.
//
//   GET  -> the current row { version, list, signature }, or null
//   POST { list, signature } -> stores it, if Bruno signed it
//
// Called only by tools/pioneiros.mjs on Bruno's PC (the apps read the table
// directly, supabase/migrations/0053_pioneer_list.sql). No account and no
// secret are needed to call it, on purpose: the signature is the
// permission. Only a list signed with the Pioneiros key, kept in Bruno's
// password manager, is accepted, and only with a higher version than the
// one stored, so neither a stranger nor a replayed old list gets in. The
// apps check the same signature again themselves, so even this function is
// not trusted to have done it.
//
// Nothing here names anyone: the list holds hashes of ids. The hosting logs
// keep the caller's IP address, as for every request.

import { createClient } from "jsr:@supabase/supabase-js@2";

// Must equal PUBLIC_KEY in tools/pioneiros.mjs and PIONEER_PUBLIC_KEY in
// app/src/pioneers/pioneers.ts.
const PIONEER_PUBLIC_KEY = "exj5cnFJwldF0t7+7WoayUIjInbKcpf4kF1mPft4tCY=";
const FORMAT = "seixo-pioneiros-1";
const HASH = /^[0-9a-f]{32}$/;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

async function signedByBruno(list: string, signature: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey("raw", fromBase64(PIONEER_PUBLIC_KEY), { name: "Ed25519" }, false, [
      "verify",
    ]);
    return await crypto.subtle.verify("Ed25519", key, fromBase64(signature), new TextEncoder().encode(list));
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: stored, error: readError } = await admin
    .from("pioneer_list")
    .select("version, list, signature")
    .maybeSingle();
  if (readError) return json({ error: "read failed" }, 500);

  if (req.method === "GET") return json(stored ?? null);
  if (req.method !== "POST") return json({ error: "method" }, 405);

  let body: { list?: unknown; signature?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "not json" }, 400);
  }
  const { list, signature } = body;
  if (typeof list !== "string" || typeof signature !== "string" || list.length > 65536 || signature.length > 128) {
    return json({ error: "shape" }, 400);
  }
  if (!(await signedByBruno(list, signature))) return json({ error: "signature" }, 403);

  let parsed: { format?: unknown; version?: unknown; pioneers?: unknown };
  try {
    parsed = JSON.parse(list);
  } catch {
    return json({ error: "list not json" }, 400);
  }
  const { format, version, pioneers } = parsed;
  if (
    format !== FORMAT ||
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    !Array.isArray(pioneers) ||
    !pioneers.every((p) => typeof p === "string" && HASH.test(p))
  ) {
    return json({ error: "list shape" }, 400);
  }
  if (stored && version <= stored.version) return json({ error: "older", stored: stored.version }, 409);

  const { error: writeError } = await admin
    .from("pioneer_list")
    .upsert({ id: 1, version, list, signature, updated_at: new Date().toISOString() });
  if (writeError) return json({ error: "write failed" }, 500);
  return json({ version, count: pioneers.length });
});
