// Wakes the other phone in a conversation, so a voice call rings even when
// Seixo is closed there: a VoIP push through Apple for an iPhone, a
// high-priority data message through Google's Firebase (FCM) for Android.
//
// The caller's phone calls this right after sending the call's offer as an
// ordinary encrypted message (app/src/calls/callPush.ts). The push carries
// only the call's id, a random number made on the caller's phone; the woken
// app then reads the offer through its normal sync and names the caller from
// its own contacts. Apple sees a push to a device and nothing else.
//
// What this function learns, and does not keep: that the authenticated
// caller asked for the other member of this conversation to be rung (or,
// for a conversation that exists only on the phones, that someone holding
// this person's access key did, without learning who), and,
// when the caller gives up before an answer, that it stopped ringing
// unanswered (a second request, `cancel`, so a closed Android app stops its
// ringing notification; iOS ends its own call from the encrypted message).
// Nothing
// is written to the database. The hosting platform logs the request, as it
// logs every request (see the privacy policy).
//
// Secrets (set in the Supabase dashboard, never in this repository):
//   APNS_KEY_P8   the contents of the AuthKey_XXXXXXXXXX.p8 file
//   APNS_KEY_ID   its 10-character key id
//   APNS_TEAM_ID  the Apple developer team id
//   FCM_SERVICE_ACCOUNT  the Firebase service account key, the whole JSON
//                        file, for Android (project seixo-7cdfc)
//
// See supabase/migrations/0038_voip_tokens.sql for who may be rung.

import { createClient } from "jsr:@supabase/supabase-js@2";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/**
 * The provider token APNs wants: a JWT signed with the .p8 key (ES256).
 *
 * Apple rejects tokens older than an hour and also complains when a new one
 * is made more often than every 20 minutes, so one is kept for 50 minutes
 * while this function stays warm.
 */
let cachedJwt: { value: string; madeAt: number } | null = null;

function base64url(bytes: Uint8Array | string): string {
  const raw = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let binary = "";
  raw.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function providerToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedJwt && now - cachedJwt.madeAt < 50 * 60) return cachedJwt.value;

  const keyId = Deno.env.get("APNS_KEY_ID")!;
  const teamId = Deno.env.get("APNS_TEAM_ID")!;
  const pem = Deno.env.get("APNS_KEY_P8")!;
  const der = Uint8Array.from(
    atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")),
    (c) => c.charCodeAt(0),
  );
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);

  const unsigned = `${base64url(JSON.stringify({ alg: "ES256", kid: keyId }))}.${base64url(
    JSON.stringify({ iss: teamId, iat: now }),
  )}`;
  // WebCrypto's ECDSA signature is already r||s, the form JWT expects.
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned)),
  );
  const value = `${unsigned}.${base64url(signature)}`;
  cachedJwt = { value, madeAt: now };
  return value;
}

/**
 * An OAuth access token for FCM, from the service account: a JWT signed with
 * its RSA key (RS256), exchanged at Google's token endpoint. Valid for an
 * hour; kept for 50 minutes while this function stays warm.
 */
let cachedFcm: { token: string; projectId: string; madeAt: number } | null = null;

async function fcmAccess(): Promise<{ token: string; projectId: string }> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedFcm && now - cachedFcm.madeAt < 50 * 60) return cachedFcm;

  const account = JSON.parse(Deno.env.get("FCM_SERVICE_ACCOUNT")!) as {
    client_email: string;
    private_key: string;
    project_id: string;
  };
  const der = Uint8Array.from(
    atob(account.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")),
    (c) => c.charCodeAt(0),
  );
  const key = await crypto.subtle.importKey(
    "pkcs8",
    der,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const unsigned = `${base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${base64url(
    JSON.stringify({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  )}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)),
  );
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${base64url(signature)}`,
    }),
  });
  const body = await response.json();
  if (!response.ok || typeof body.access_token !== "string") {
    throw new Error(`fcm token exchange failed: ${response.status}`);
  }
  cachedFcm = { token: body.access_token, projectId: account.project_id, madeAt: now };
  return cachedFcm;
}

/** Rings an Android phone: a data message only, which Seixo itself shows. */
async function sendFcm(
  admin: ReturnType<typeof createClient>,
  token: string,
  callId: string,
  cancel: boolean,
): Promise<Response> {
  if (!Deno.env.get("FCM_SERVICE_ACCOUNT")) return json(503, { error: "android calls push not configured" });
  const { token: access, projectId } = await fcmAccess();
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
    method: "POST",
    headers: { authorization: `Bearer ${access}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        // Data only, no notification block: Android hands it to the app
        // (CallMessagingService), which shows the ringing call itself.
        data: cancel ? { c: callId, end: "1" } : { c: callId },
        // High priority is what lets it through Doze and wake a locked
        // phone. Same 40 seconds as Apple's expiry: late is worse than never.
        android: { priority: "HIGH", ttl: "40s" },
      },
    }),
  });
  if (response.ok) return json(200, { sent: true });

  const detail = await response.json().catch(() => undefined);
  const status = detail?.error?.status;
  // A token Google no longer recognises is removed, so it is not tried again.
  if (response.status === 404 || status === "NOT_FOUND" || status === "UNREGISTERED") {
    await admin.from("voip_tokens").delete().eq("token", token);
  }
  console.error("fcm refused", response.status, status);
  return json(200, { sent: false });
}

type Target = { token: string; topic: string; sandbox: boolean; cancel_ok: boolean };

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json(405, { error: "method not allowed" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  let body: { channel_id?: unknown; recipient?: unknown; access_key?: unknown; call_id?: unknown; cancel?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "invalid body" });
  }
  const callId = typeof body.call_id === "string" ? body.call_id : "";
  if (!/^[0-9a-f]{32}$/.test(callId)) return json(400, { error: "invalid call id" });

  const admin = createClient(supabaseUrl, serviceRoleKey);
  let target: Target | undefined;

  if (typeof body.recipient === "string") {
    // Seixo 2.0 (migration 0050): a conversation that lives only on the
    // phones has no channel. The caller is not logged in on this path, on
    // purpose, as for a sealed delivery: the server learns that someone
    // holding this person's access key asked to ring them, not who. The
    // request's own token is the public anon key and is not read.
    const recipient = body.recipient;
    const accessKey = typeof body.access_key === "string" ? body.access_key : "";
    if (!/^[0-9a-f-]{36}$/i.test(recipient) || accessKey.length > 64) {
      return json(400, { error: "invalid recipient" });
    }
    const { data: targets, error: targetError } = await admin.rpc("call_push_target_sealed", {
      recipient,
      access_key: accessKey,
    });
    // The rate limit too (mailbox_busy): not rung, said the same way.
    if (targetError) return json(200, { sent: false });
    target = (targets ?? [])[0] as Target | undefined;
  } else {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json(401, { error: "missing authorization header" });
    // The caller is who their own session says, never a field in the body.
    const callerClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: userData, error: userError } = await callerClient.auth.getUser();
    if (userError || !userData.user) return json(401, { error: "invalid session" });

    const channelId = typeof body.channel_id === "string" ? body.channel_id : "";
    if (!/^[0-9a-f-]{36}$/i.test(channelId)) return json(400, { error: "invalid channel or call id" });
    const { data: targets, error: targetError } = await admin.rpc("call_push_target", {
      caller: userData.user.id,
      channel: channelId,
    });
    if (targetError) return json(500, { error: "lookup failed" });
    target = (targets ?? [])[0] as Target | undefined;
  }
  // Not a member, not a two-person conversation, blocked, a wrong key, or
  // the other phone has no VoIP token: all look the same from outside, on
  // purpose.
  if (!target) return json(200, { sent: false });

  const cancel = body.cancel === true;
  if (target.topic === "android") return await sendFcm(admin, target.token, callId, cancel);
  // An iPhone stops ringing from a second push only if its app understands
  // it (1.22.0, migration 0046): an older app would ring again, taking it
  // for a new call, so those are left to the caller's encrypted "end".
  if (cancel && !target.cancel_ok) return json(200, { sent: false });

  if (!Deno.env.get("APNS_KEY_P8") || !Deno.env.get("APNS_KEY_ID") || !Deno.env.get("APNS_TEAM_ID")) {
    return json(503, { error: "calls push not configured" });
  }

  const host = target.sandbox ? "api.sandbox.push.apple.com" : "api.push.apple.com";
  const response = await fetch(`https://${host}/3/device/${target.token}`, {
    method: "POST",
    headers: {
      authorization: `bearer ${await providerToken()}`,
      "apns-topic": target.topic,
      "apns-push-type": "voip",
      "apns-priority": "10",
      // A call that could not be delivered within 40 seconds has stopped
      // ringing on the caller's side; better never than late.
      "apns-expiration": String(Math.floor(Date.now() / 1000) + 40),
    },
    // `end`: the caller gave up; the app ends the ringing call
    // (modules/calls-expo/ios/CallCoordinator.swift). Still only the call's
    // random id, nothing else.
    body: JSON.stringify(cancel ? { c: callId, end: 1 } : { c: callId }),
  });

  if (response.status === 200) return json(200, { sent: true });

  const reason = await response.json().then((r) => r?.reason).catch(() => undefined);
  // A token Apple no longer recognises is removed, so it is not tried again.
  if (response.status === 410 || reason === "BadDeviceToken" || reason === "Unregistered") {
    await admin.from("voip_tokens").delete().eq("token", target.token);
  }
  console.error("apns refused", response.status, reason);
  return json(200, { sent: false });
});
