// The automatic demo account's phone. See migration 0032 for why it exists
// and packages/demo-account for the Signal Protocol side.
//
// Two actions, both behind the shared secret in the vault (checked by the
// database, never known here):
//
//   setup  creates the account once: an auth user, its identity and prekeys,
//          the state row. Run by hand; returns the account's id.
//   drain  greets whoever has just opened a conversation with the account
//          (demo_account_greetings, migration 0033), then answers whatever
//          is waiting in demo_account_inbox. Called by the triggers, and by a
//          retry job.
//
// It runs as the account itself (signed in with its password), so every
// message it sends passes the same policies and triggers as a phone's: the
// other person is notified, a block applies, a restriction would too.
//
// Logs nothing about what it reads or who wrote. The WebAssembly and the photo
// come from this repository at a fixed commit and are checked against their
// SHA-256 before use, so nobody who can change GitHub can change what runs.

import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  add_one_time_prekeys,
  create,
  decrypt,
  encrypt,
  has_session,
  initiate,
  initSync,
  seal_attachment,
} from "./demo_account.js";

const ASSETS =
  "https://raw.githubusercontent.com/Xeixos-corp/seixo/82c3d73880554939ae1a54b0fc6fe070c6dd33e2/supabase/functions/demo-account/assets/";
const WASM_SHA256 = "6c97e4554b60e39871e46435c9cf487ca3dc42bcc7255edaa7496d0b0ae3cfb9";
const PHOTO_SHA256 = "aa4c87d792376be865c33b739c971fbdecf9689bf0771ebb1da1165d4326268c";
const PHOTO_WIDTH = 1280;
const PHOTO_HEIGHT = 851;
// The 24-pixel preview the app shows while the photo downloads
// (messaging/attachments.ts makes the same thing on a phone).
const PHOTO_PREVIEW =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAAQABgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCgtta6kwlgtVZ2H3VcLzT7fQL2WbENg+D2U5H51ShOm6YAxvZJgvXYi8fUZzVx/HtraxhIIZSB/FHMEJ/Ja9WVRHnxgUfE082mxjT4SYLhD/pBBGRxwoPr60Viavr9heRyJDpnks/Jkad3Yn1ornlJt7nRGKSP/9k=";

// The demo account's own profile (app 1.21.0), so App Review sees what a
// received profile looks like and where Hide and Report are: the name, and
// a square of the sample photo (256 px JPEG). Not the app's pebble: that is
// the verified Seixo conversation's, and only the badge should look official. Sent once to each person,
// silently, before the greeting. The date is fixed, so a resend is the same
// profile and changes nothing on the phone.
const PROFILE_NAME = "Seixo Demo";
const PROFILE_UPDATED_AT = "2026-12-03T00:00:00.000Z";
const PROFILE_PHOTO =
  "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";

const EMAIL = "demo-account@seixo.invalid";
const DAY_SECONDS = 24 * 60 * 60;
const MIN_PUBLISHED_PREKEYS = 20;
const PREKEY_BATCH = 50;
/** Short replies after the script, per person per day. */
const DAILY_REPLIES = 20;

// The script. English: it is read by App Review. The second message must trip
// the app's filter (messaging/contentFilter.ts) so it arrives hidden.
const SCRIPT_GREETING =
  "Hi! I'm Seixo's automatic demo account, here so the app can be tried on a single phone. I'll send a message with offensive language, a photo, and how to report and block.";
const SCRIPT_OFFENSIVE =
  "You're a fucking idiot. (A sample offensive message: Seixo's filter hides messages like this until you tap them.)";
const SCRIPT_HOW_TO =
  "Try the safety features: press and hold any of my messages to Report it or Delete it, or tap ⋯ at the top and choose Block. Reports reach the Seixo team, who act on them within 24 hours. You can also call me with the phone icon: I answer and play your own voice back.";
const SHORT_REPLY =
  "This is an automatic demo account, so it can't really chat. Press and hold any message to report or delete it, or tap ⋯ at the top and choose Block. Tap the phone icon to call me and hear your own voice.";
// Sent only if the echo below cannot be set up (Cloudflare unreachable, or not
// configured): the call is declined rather than left ringing, and this says
// how calls can be tried instead.
const CALL_REPLY =
  "I'm an automatic account and couldn't take your call just now, so I declined it. You can try again in a minute, or try voice calls between two iPhones: send an invite (or swap IDs) and tap the phone icon at the top of the conversation.";

// ── Calls: an echo through Cloudflare's SFU ──────────────────────────────
//
// So a call can be tried with one phone (App Review, or anyone testing their
// microphone). This function cannot hold a call open itself: it runs for
// seconds. Cloudflare's SFU can. The caller's audio is published to an SFU
// session, then the same session subscribes to it, which sends it straight
// back. That second step needs a new offer to the phone mid-call, which the
// app answers (messaging/payload.ts, `renegotiate`).
//
// The signalling still travels encrypted with Signal, like every message to
// this account. The sound itself is not end-to-end encrypted on a call to the
// demo account: the SFU decrypts it in order to send it back, as this account
// reads the messages written to it. The privacy policy says both.
//
// Secrets: CF_SFU_APP_ID, CF_SFU_APP_SECRET (Cloudflare Realtime, Serverless
// SFU). Its egress shares Cloudflare's free 1,000 GB with the TURN relay.

const SFU_APP_ID = Deno.env.get("CF_SFU_APP_ID");
const SFU_APP_SECRET = Deno.env.get("CF_SFU_APP_SECRET");

async function sfu(path: string, method: string, body?: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(`https://rtc.live.cloudflare.com/v1/apps/${SFU_APP_ID}${path}`, {
    method,
    headers: { Authorization: `Bearer ${SFU_APP_SECRET}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`sfu ${method} ${path.split("/").slice(-1)[0]} ${response.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}

/** The mid of the first audio section of an SDP. */
function audioMid(sdp: string): string | null {
  let inAudio = false;
  for (const line of sdp.split(/\r?\n/)) {
    if (line.startsWith("m=")) inAudio = line.startsWith("m=audio");
    else if (inAudio && line.startsWith("a=mid:")) return line.slice(6).trim();
  }
  return null;
}

type CallSignal = { i: string; y: string; s?: string };

/** A call signal carried by this message (app/src/messaging/payload.ts, `v`), if any. */
function callSignal(plaintext: string): CallSignal | null {
  if (!plaintext.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(plaintext);
    if (parsed?.k !== "seixo.msg.v1" || typeof parsed?.v?.i !== "string" || typeof parsed?.v?.y !== "string") return null;
    return { i: parsed.v.i, y: parsed.v.y, s: typeof parsed.v.s === "string" ? parsed.v.s : undefined };
  } catch {
    return null;
  }
}

const callPayload = (v: CallSignal) => JSON.stringify({ k: "seixo.msg.v1", t: "", v });

type Peers = Record<
  string,
  {
    scripted?: boolean;
    /** Has been sent the demo account's profile (1.21.0). */
    profiled?: boolean;
    day?: string;
    count?: number;
    /** The call in progress with this person: its id and its Cloudflare SFU session. */
    call?: { id: string; session: string };
  }
>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function hex(bytes: ArrayBuffer | Uint8Array): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** bytea as PostgREST writes it ("\x0a1b..."). */
function toBytea(bytes: Uint8Array): string {
  return `\\x${hex(bytes)}`;
}

function fromBytea(value: string): Uint8Array {
  const digits = value.startsWith("\\x") ? value.slice(2) : value;
  const out = new Uint8Array(digits.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(digits.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

// ── Pinned assets ────────────────────────────────────────────────────────

let photo: Uint8Array | null = null;
let ready: Promise<void> | null = null;

async function fetchPinned(name: string, sha256: string): Promise<Uint8Array> {
  const response = await fetch(ASSETS + name);
  if (!response.ok) throw new Error(`asset ${name}: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const digest = hex(await crypto.subtle.digest("SHA-256", bytes));
  if (digest !== sha256) throw new Error(`asset ${name}: checksum mismatch`);
  return bytes;
}

function loadAssets(): Promise<void> {
  ready ??= (async () => {
    const [wasm, image] = await Promise.all([
      fetchPinned("demo_account_bg.wasm", WASM_SHA256),
      fetchPinned("photo.jpg", PHOTO_SHA256),
    ]);
    initSync({ module: wasm });
    photo = image;
  })().catch((error) => {
    ready = null; // try again on the next call
    throw error;
  });
  return ready;
}

// ── Clients ──────────────────────────────────────────────────────────────

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

async function signInAsDemo(password: string): Promise<SupabaseClient> {
  const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email: EMAIL, password });
  if (error) throw new Error(`sign-in refused (${error.status ?? "?"})`);
  return client;
}

// ── Setup ────────────────────────────────────────────────────────────────

async function publishPrekeys(
  demo: SupabaseClient,
  userId: string,
  prekeys: { id: number; publicKey: string }[],
): Promise<void> {
  const { error } = await demo.from("one_time_prekeys").insert(
    prekeys.map((p) => ({ owner_id: userId, prekey_id: p.id, public_key: p.publicKey })),
  );
  if (error) throw new Error(`publishing prekeys failed (${error.code})`);
}

async function setup(): Promise<Response> {
  const { data: existing } = await admin.from("demo_account").select("user_id").maybeSingle();
  if (existing) return json({ userId: existing.user_id, created: false });

  const password = hex(crypto.getRandomValues(new Uint8Array(32)));
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: EMAIL,
    password,
    email_confirm: true,
  });
  if (createError || !created.user) return json({ error: "could not create the user" }, 500);
  const userId = created.user.id;

  const out = create(Date.now(), PREKEY_BATCH);
  const bundle = JSON.parse(out.json);
  const state = out.state;
  out.free();

  const demo = await signInAsDemo(password);
  const { error: identityError } = await demo.from("identities").insert({
    user_id: userId,
    identity_public_key: bundle.identityPublicKey,
    registration_id: bundle.registrationId,
  });
  if (identityError) return json({ error: `identity (${identityError.code})` }, 500);

  const { error: signedError } = await demo.from("signed_prekeys").insert({
    owner_id: userId,
    signed_prekey_id: bundle.signedPrekeyId,
    public_key: bundle.signedPrekeyPublic,
    signature: bundle.signedPrekeySignature,
    kyber_prekey_id: bundle.kyberPrekeyId,
    kyber_prekey_public_key: bundle.kyberPrekeyPublic,
    kyber_prekey_signature: bundle.kyberPrekeySignature,
  });
  if (signedError) return json({ error: `signed prekey (${signedError.code})` }, 500);
  await publishPrekeys(demo, userId, bundle.oneTimePrekeys);

  const { error: rowError } = await admin.from("demo_account").insert({
    user_id: userId,
    password,
    state: toBytea(state),
  });
  if (rowError) return json({ error: `state row (${rowError.code})` }, 500);
  return json({ userId, created: true });
}

// ── Answering ────────────────────────────────────────────────────────────

type Lease = { user_id: string; password: string; state: string; peers: Peers };

async function take(): Promise<Lease | null> {
  // Another instance may be mid-conversation; wait for it rather than give
  // up, so a burst of messages is answered in one pass or the next.
  for (let attempt = 0; attempt < 20; attempt++) {
    const { data } = await admin.rpc("demo_account_take", { seconds: 90 });
    if (Array.isArray(data) && data.length > 0) return data[0] as Lease;
    await sleep(1000);
  }
  return null;
}

/** Messages that change something rather than say something get no reply. */
function isControl(plaintext: string): boolean {
  if (!plaintext.startsWith("{")) return false;
  try {
    const parsed = JSON.parse(plaintext);
    if (parsed?.k !== "seixo.msg.v1") return false;
    return ["x", "z", "e", "s", "n", "v", "q"].some((field) => parsed[field] !== undefined);
  } catch {
    return false;
  }
}

class Conversation {
  constructor(
    private demo: SupabaseClient,
    private selfId: string,
    private peerId: string,
    private channelId: string,
    public state: Uint8Array,
  ) {}

  private seal(plaintext: string): string {
    const out = encrypt(this.state, this.selfId, this.peerId, plaintext, Date.now());
    this.state = out.state;
    const wire = out.json;
    out.free();
    return wire;
  }

  /** Returns the new message's id, or null if the server refused it. */
  async send(plaintext: string, serverTtlSeconds = DAY_SECONDS, silent = false): Promise<string | null> {
    const ciphertext = this.seal(plaintext);
    const { data, error } = await this.demo
      .from("messages")
      .insert({
        channel_id: this.channelId,
        ciphertext,
        expires_at: new Date(Date.now() + serverTtlSeconds * 1000).toISOString(),
        silent,
      })
      .select("id")
      .single();
    if (error || !data) {
      console.error("[demo-account] send refused", error?.code);
      return null;
    }
    return data.id as string;
  }

  /**
   * The demo account's profile, in the app's profile payload
   * (app/src/messaging/payload.ts, field q), silent like a phone's. No text:
   * builds before 1.21.0 drop a message with none, unseen.
   */
  async sendProfile(): Promise<boolean> {
    const payload = JSON.stringify({
      k: "seixo.msg.v1",
      t: "",
      q: { n: PROFILE_NAME, i: PROFILE_PHOTO, u: PROFILE_UPDATED_AT },
    });
    return (await this.send(payload, 7 * DAY_SECONDS, true)) !== null;
  }

  async sendPhoto(): Promise<boolean> {
    const sealed = seal_attachment(photo!);
    const key = sealed.key;
    const bytes = sealed.sealed;
    sealed.free();
    // The app's image payload (messaging/payload.ts), with the text older
    // builds show instead of the picture.
    const payload = JSON.stringify({
      k: "seixo.msg.v1",
      t: "Photo",
      l: DAY_SECONDS,
      i: { k: base64(key), w: PHOTO_WIDTH, h: PHOTO_HEIGHT, b: PHOTO_PREVIEW },
    });
    const id = await this.send(payload);
    if (!id) return false;
    // Named after its message, uploaded after it, as a phone does.
    const { error } = await this.demo.storage
      .from("attachments")
      .upload(id, bytes, { contentType: "application/octet-stream" });
    if (error) console.error("[demo-account] photo upload refused");
    return !error;
  }
}

async function runScript(conversation: Conversation): Promise<void> {
  for (const step of [
    () => conversation.send(SCRIPT_GREETING),
    () => conversation.send(SCRIPT_OFFENSIVE),
    () => conversation.sendPhoto(),
    () => conversation.send(SCRIPT_HOW_TO),
  ]) {
    // A pause between them, so they arrive as separate messages in order
    // and read like someone typing rather than a burst.
    if (!(await step())) break;
    await sleep(1200);
  }
}

/**
 * The other person's published prekey bundle, claiming one of their one-time
 * prekeys exactly as a phone starting a conversation does
 * (app/src/transport/identities.ts, claimPeerPrekeyBundle).
 */
async function fetchBundle(peerId: string): Promise<Record<string, unknown> | null> {
  const [{ data: identity }, { data: signed }] = await Promise.all([
    admin.from("identities").select("identity_public_key, registration_id").eq("user_id", peerId).maybeSingle(),
    admin
      .from("signed_prekeys")
      .select("signed_prekey_id, public_key, signature, kyber_prekey_id, kyber_prekey_public_key, kyber_prekey_signature")
      .eq("owner_id", peerId)
      .maybeSingle(),
  ]);
  if (!identity || !signed) return null;
  const { data: oneTime } = await admin
    .from("one_time_prekeys")
    .select("id, prekey_id, public_key")
    .eq("owner_id", peerId)
    .limit(1)
    .maybeSingle();
  if (oneTime) await admin.from("one_time_prekeys").delete().eq("id", oneTime.id);
  return {
    registrationId: identity.registration_id,
    identityKey: identity.identity_public_key,
    signedPrekeyId: signed.signed_prekey_id,
    signedPrekeyPublic: signed.public_key,
    signedPrekeySignature: signed.signature,
    kyberPrekeyId: signed.kyber_prekey_id,
    kyberPrekeyPublic: signed.kyber_prekey_public_key,
    kyberPrekeySignature: signed.kyber_prekey_signature,
    oneTimePrekeyId: oneTime?.prekey_id ?? null,
    oneTimePrekeyPublic: oneTime?.public_key ?? null,
  };
}

/**
 * Speaks first to someone who has just opened a conversation with the demo
 * account, once. Waits a few seconds after the conversation was created, so
 * the phone has finished setting it up and is listening when the greeting
 * arrives.
 */
async function greet(
  lease: Lease,
  demo: SupabaseClient,
  state: Uint8Array,
  item: { channel_id: string; peer_id: string; created_at: string },
): Promise<Uint8Array> {
  const peer = (lease.peers[item.peer_id] ??= {});
  if (peer.scripted) return state; // already greeted, or already answered

  const age = Date.now() - Date.parse(item.created_at);
  if (age < 4000) await sleep(4000 - age);

  if (!has_session(state, item.peer_id)) {
    const bundle = await fetchBundle(item.peer_id);
    if (!bundle) {
      console.error("[demo-account] no bundle to greet with");
      return state;
    }
    try {
      const out = initiate(state, lease.user_id, item.peer_id, JSON.stringify(bundle), Date.now());
      state = out.state;
      out.free();
    } catch {
      console.error("[demo-account] could not start a session");
      return state;
    }
  }

  const conversation = new Conversation(demo, lease.user_id, item.peer_id, item.channel_id, state);
  if (!peer.profiled) peer.profiled = await conversation.sendProfile();
  peer.scripted = true;
  await runScript(conversation);
  return conversation.state;
}

async function answer(
  lease: Lease,
  demo: SupabaseClient,
  state: Uint8Array,
  item: { message_id: string; peer_id: string },
): Promise<Uint8Array> {
  const { data: message } = await admin
    .from("messages")
    .select("channel_id, ciphertext")
    .eq("id", item.message_id)
    .maybeSingle();
  if (!message) return state; // expired or deleted meanwhile

  let plaintext: string;
  try {
    const wire = JSON.parse(message.ciphertext);
    const out = decrypt(state, lease.user_id, item.peer_id, wire.t, wire.c);
    state = out.state;
    plaintext = JSON.parse(out.json).plaintext;
    out.free();
  } catch {
    console.error("[demo-account] could not open a message");
    return state;
  }
  const call = callSignal(plaintext);
  if (call) return await answerCall(lease, demo, state, item.peer_id, message.channel_id, call);
  if (isControl(plaintext)) return state;

  const conversation = new Conversation(demo, lease.user_id, item.peer_id, message.channel_id, state);
  const peer = (lease.peers[item.peer_id] ??= {});
  const today = new Date().toISOString().slice(0, 10);
  if (!peer.profiled) peer.profiled = await conversation.sendProfile();

  if (!peer.scripted) {
    peer.scripted = true;
    await runScript(conversation);
  } else {
    if (peer.day !== today) {
      peer.day = today;
      peer.count = 0;
    }
    if ((peer.count ?? 0) < DAILY_REPLIES) {
      peer.count = (peer.count ?? 0) + 1;
      await conversation.send(SHORT_REPLY);
    }
  }
  return conversation.state;
}

/**
 * A call to the demo account: answered with an echo of the caller's own
 * voice, through Cloudflare's SFU. Not counted against the daily replies.
 */
async function answerCall(
  lease: Lease,
  demo: SupabaseClient,
  state: Uint8Array,
  peerId: string,
  channelId: string,
  call: CallSignal,
): Promise<Uint8Array> {
  const peer = (lease.peers[peerId] ??= {});
  const conversation = new Conversation(demo, lease.user_id, peerId, channelId, state);

  if (call.y === "o" && call.s) {
    try {
      if (!SFU_APP_ID || !SFU_APP_SECRET) throw new Error("sfu not configured");
      const mid = audioMid(call.s);
      if (mid === null) throw new Error("no audio in offer");
      const { sessionId } = (await sfu("/sessions/new", "POST")) as { sessionId: string };
      const pushed = (await sfu(`/sessions/${sessionId}/tracks/new`, "POST", {
        sessionDescription: { type: "offer", sdp: call.s },
        tracks: [{ location: "local", mid, trackName: "voice" }],
      })) as { sessionDescription: { sdp: string } };
      await conversation.send(callPayload({ i: call.i, y: "a", s: pushed.sessionDescription.sdp }), DAY_SECONDS, true);
      peer.call = { id: call.i, session: sessionId };
      // Give the phone a moment to connect before asking for its own audio
      // back: the SFU can only forward a track that has started arriving.
      await sleep(2500);
      const pulled = (await sfu(`/sessions/${sessionId}/tracks/new`, "POST", {
        tracks: [{ location: "remote", sessionId, trackName: "voice" }],
      })) as { requiresImmediateRenegotiation?: boolean; sessionDescription?: { sdp: string } };
      if (pulled.requiresImmediateRenegotiation && pulled.sessionDescription) {
        await conversation.send(callPayload({ i: call.i, y: "u", s: pulled.sessionDescription.sdp }), DAY_SECONDS, true);
      }
    } catch (error) {
      console.error("[demo-account] could not answer a call:", error instanceof Error ? error.message : "unknown");
      delete peer.call;
      await conversation.send(callPayload({ i: call.i, y: "r" }), DAY_SECONDS, true);
      await conversation.send(CALL_REPLY);
    }
    return conversation.state;
  }

  if (call.y === "w" && call.s && peer.call?.id === call.i) {
    try {
      await sfu(`/sessions/${peer.call.session}/renegotiate`, "PUT", {
        sessionDescription: { type: "answer", sdp: call.s },
      });
    } catch (error) {
      console.error("[demo-account] could not complete the echo:", error instanceof Error ? error.message : "unknown");
    }
    return conversation.state;
  }

  // An end, or anything else: the SFU drops a session on its own once no
  // audio has arrived for 30 seconds, so there is nothing to close.
  if (call.y === "e" && peer.call?.id === call.i) delete peer.call;
  return conversation.state;
}

async function topUpPrekeys(demo: SupabaseClient, userId: string, state: Uint8Array): Promise<Uint8Array> {
  const { count } = await admin
    .from("one_time_prekeys")
    .select("*", { count: "exact", head: true })
    .eq("owner_id", userId);
  if ((count ?? 0) >= MIN_PUBLISHED_PREKEYS) return state;
  const out = add_one_time_prekeys(state, PREKEY_BATCH);
  const next = out.state;
  const prekeys = JSON.parse(out.json);
  out.free();
  await publishPrekeys(demo, userId, prekeys);
  return next;
}

async function drain(): Promise<Response> {
  let answered = 0;
  for (let pass = 0; pass < 5; pass++) {
    const lease = await take();
    if (!lease) return json({ answered, busy: true });

    let state = fromBytea(lease.state);
    try {
      const demo = await signInAsDemo(lease.password);
      for (;;) {
        const { data: greetings } = await admin
          .from("demo_account_greetings")
          .select("channel_id, peer_id, created_at")
          .order("created_at", { ascending: true })
          .limit(10);
        if (!greetings || greetings.length === 0) break;
        for (const item of greetings) {
          state = await greet(lease, demo, state, item);
          await admin.rpc("demo_account_put", {
            new_state: toBytea(state),
            new_peers: lease.peers,
            release: false,
          });
          await admin.from("demo_account_greetings").delete().eq("channel_id", item.channel_id);
          answered++;
        }
      }
      for (;;) {
        const { data: items } = await admin
          .from("demo_account_inbox")
          .select("message_id, peer_id")
          .order("created_at", { ascending: true })
          .limit(10);
        if (!items || items.length === 0) break;
        for (const item of items) {
          state = await answer(lease, demo, state, item);
          // Saved after every message: the ratchet has moved, and losing
          // that would leave the next message from this person unreadable.
          await admin.rpc("demo_account_put", {
            new_state: toBytea(state),
            new_peers: lease.peers,
            release: false,
          });
          await admin.from("demo_account_inbox").delete().eq("message_id", item.message_id);
          answered++;
        }
      }
      state = await topUpPrekeys(demo, lease.user_id, state);
    } finally {
      await admin.rpc("demo_account_put", {
        new_state: toBytea(state),
        new_peers: lease.peers,
        release: true,
      });
    }

    // Something may have arrived after the last check, from a caller that
    // gave up waiting for the lease.
    const [{ count: waiting }, { count: toGreet }] = await Promise.all([
      admin.from("demo_account_inbox").select("*", { count: "exact", head: true }),
      admin.from("demo_account_greetings").select("*", { count: "exact", head: true }),
    ]);
    if (!waiting && !toGreet) break;
  }
  return json({ answered });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const secret = req.headers.get("x-demo-secret");
  if (!secret) return json({ error: "not authorised" }, 401);
  const { data: allowed } = await admin.rpc("check_demo_account_secret", { secret });
  if (allowed !== true) return json({ error: "not authorised" }, 401);

  let action: string | undefined;
  try {
    action = (await req.json())?.action;
  } catch {
    // fall through
  }

  try {
    await loadAssets();
    if (action === "setup") return await setup();
    if (action === "drain") return await drain();
    return json({ error: "unknown action" }, 400);
  } catch (error) {
    console.error("[demo-account] failed:", error instanceof Error ? error.message : "unknown");
    return json({ error: "failed" }, 500);
  }
});
