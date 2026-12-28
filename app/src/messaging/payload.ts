import type { VideoDetails } from '../store/messagesStore';
import type { LinkPreview } from './linkPreview';

/**
 * What actually travels inside an encrypted message.
 *
 * Until replies existed, the ciphertext contained exactly the message text and
 * nothing else. Replies need one more field -- which message is being answered
 * -- and that field has to live *inside* the encryption. Putting it in a
 * database column would tell the server which messages are related, which is a
 * conversation graph it currently cannot see and has no business seeing.
 *
 * Backwards and forwards compatibility, both of which matter here because two
 * phones are rarely updated at the same moment:
 *
 * - A message with no reply is still sent as bare text, byte for byte as
 *   before. An older build reads it exactly as it always did.
 * - A reply is sent as JSON carrying a marker. Decoding anything that is not
 *   marked JSON falls back to treating the whole string as text, so an older
 *   build's plain message is read correctly by a newer one.
 *
 * The one gap, stated plainly: an older build receiving a *reply* shows the
 * raw JSON, because it has no idea this format exists. There is no way around
 * that without having shipped the decoder first. It resolves as soon as both
 * devices are on this version.
 *
 * Note what a reply does NOT carry: the quoted text. Only the id. Copying the
 * quoted text would mean a fragment of a message that has since expired living
 * on inside a newer one, under a different timer -- an exception to the
 * disappearing-message promise that the person who sent it would never know
 * about. The quote is looked up locally instead, and shows as unavailable when
 * the original is genuinely gone. See docs/threat-model.md.
 */

const MARKER = 'seixo.msg.v1';

type Encoded = {
  /** Marker, so a plain text message that happens to be valid JSON is not misread. */
  k: typeof MARKER;
  /** The message text. */
  t: string;
  /** Id of the message being replied to. */
  r?: string;
  /**
   * Id of a message this one replaces.
   *
   * An edit has to travel as a new message. The ciphertext already on the
   * server cannot simply be rewritten: each message is encrypted with a key
   * used once and then destroyed, so the recipient either already spent that
   * key reading the original -- and could never read a replacement -- or has
   * not read it yet and would find a message encrypted with a key that no
   * longer fits anything. The Double Ratchet makes editing in place
   * impossible, not merely awkward.
   */
  e?: string;
  /**
   * A reaction: the id of the message being reacted to. `t` carries the emoji,
   * or an empty string to take the reaction back.
   *
   * Reactions ride the same encrypted path as everything else -- there is no
   * other way to reach the other device -- but they are marked `silent` on the
   * wire so they do not fire a push notification each
   * (supabase/migrations/0015_silent_messages.sql).
   */
  x?: string;
  /**
   * Deletes a message from every phone in the conversation: the id of the
   * message to remove.
   *
   * Deleting the row on the server only reached the phones that happened to
   * be connected at that moment (the realtime DELETE event). A phone that was
   * closed kept its copy until its own timer ran out -- which, for a photo,
   * could be days. This travels like any other message, so it waits on the
   * server for a phone that is offline and is applied when it comes back.
   */
  z?: string;
  /**
   * A notice that the sender took a screenshot of this conversation. Shown to
   * everyone in it as a line of its own, not as a message bubble. A courtesy,
   * not a protection: another phone's camera is never detected.
   */
  s?: 1;
  /** Voice message: the recording, base64. */
  a?: string;
  /** Voice message: duration in milliseconds, so it can be shown before playing. */
  d?: number;
  /**
   * How long this message should live on the *devices*, in seconds.
   *
   * Separate from the row's `expires_at`, which is only how long the server
   * holds it waiting for delivery. Voice messages are capped to 24 hours on
   * the server no matter what the sender chose, because audio is large and
   * the server is a waiting room, not an archive -- but the message should
   * still live for as long as the sender asked once it has arrived. Sending
   * that inside the encryption keeps the real lifetime out of the server's
   * view: it only ever learns when it may throw its copy away.
   */
  l?: number;
  /**
   * Padding. Voice recordings are encoded at a constant bitrate, so the size
   * of the ciphertext would otherwise be the duration of the recording --
   * telling the server "these two exchanged 47 seconds of speech at 21:14".
   * Rounding the payload up to a fixed bucket reduces that to a range.
   *
   * Since 2.2 everything that goes into a mailbox has it, not only voice
   * (see paddedSize), so the size no longer tells "ok" from a long answer.
   *
   * Never read. Costs bandwidth and storage, buys back a piece of metadata.
   */
  p?: string;
  /**
   * A group's name, set by its owner.
   *
   * Sent as an encrypted control message rather than stored in a column, so
   * the server never learns that a group is called "Family" -- which would be
   * a lasting, plainly readable fact about the people in it, unlike the
   * messages, which expire.
   */
  n?: string;
  /**
   * An image. Not the picture itself -- that is sealed and stored as its own
   * object, named after this message (messaging/attachments.ts). What travels
   * here, inside the encryption, is what opens it: the key, its size, and a
   * tiny blurred preview to show while the real thing downloads.
   */
  i?: EncodedImage;
  /**
   * A file: a PDF, a spreadsheet, a document. Stored and sealed exactly like
   * an image; what travels here is what opens it and what to call it. The
   * name and kind live only inside the encryption, so the server never learns
   * that someone sent "Contrato.pdf".
   */
  f?: EncodedFile;
  /**
   * A location, sent once on purpose from the paperclip menu. Only here,
   * inside the encryption: the server never learns where anyone is.
   */
  g?: EncodedLocation;
  /**
   * A sticker, as "pack/name" (stickers/pack.tsx). Only the id travels; each
   * phone draws the picture itself. `t` holds an emoji for builds without
   * the pack.
   */
  m?: string;
  /**
   * A link preview made on the sender's phone (messaging/linkPreview.ts):
   * u url, t title, d description, s site, i small JPEG in base64. Carried
   * here so the recipient never contacts the site.
   */
  w?: { u: string; t: string; d?: string; s?: string; i?: string };
  /**
   * Forwarded from another conversation: the bubble says "Forwarded". Only
   * the fact; where it came from and who wrote it first are not carried.
   */
  o?: 1;
  /**
   * The sender's optional profile (1.21.0): `n` a name, `i` a small square
   * JPEG in base64, `u` when it was last changed. `{ x: 1 }` takes it back.
   * Sent silently, only to the people the sender chose, and only inside
   * this encryption: the server never sees a name or a face.
   */
  q?: { n?: string; i?: string; u: string } | { x: 1 };
  /**
   * A group's photo (1.22.0), set by its owner: `i` a small square JPEG in
   * base64, or `{ x: 1 }` to remove it. Silent, like the group's name, and
   * only inside the encryption: the server never sees it.
   */
  h?: { i: string } | { x: 1 };
  /**
   * A voice-call signal: starting a call, answering it, ending it. Calls
   * travel as ordinary Seixo messages, encrypted like any other, so the server
   * sees a row in the conversation and cannot tell a call from a message --
   * not that one happened, not how long it lasted, not who hung up.
   */
  v?: EncodedCall;
  /**
   * The sender's mailbox access key (Seixo 2.0, docs/seixo-2.0.md 3.2): what
   * lets the recipient write back sealed, without logging in. Added to every
   * one-to-one message that travels through the mailbox (withAccessKey
   * below), so a key that changed, after a block or a restore, reaches each
   * contact with the next message they get. Never on the old path: a build
   * that predates mailboxes would have no use for it.
   */
  y?: string;
  /**
   * The group this message belongs to, when it travels through mailboxes
   * (Seixo 2.0, step 5): one sealed copy per member, each in its own
   * mailbox, so nothing on the server ties the copies to a group any more.
   * Only inside the encryption. Today the group's id is its server channel
   * id, because membership still lives on the server until release B.
   */
  c?: string;
  /**
   * The message's id, made by the sender, for a group message sent through
   * mailboxes. On the old path every member read the same row and so shared
   * its id; here each member's copy is a different row, and replies,
   * reactions, edits and deletions need one id that every phone agrees on.
   */
  u?: string;
  /**
   * Carries nothing but the access key in `y` (Seixo 2.0, step 6): sent
   * silently to every contact after this account made a new key, because it
   * blocked someone. Not shown.
   */
  j?: 1;
  /**
   * "Deliver to me silently" (1) or "as before" (0): this person muted, or
   * unmuted, the conversation it arrives in (decision D6). The server no
   * longer knows which conversation a mailbox delivery belongs to, so it
   * cannot mute; the sender's phone marks its deliveries silent instead.
   * Not shown.
   */
  b?: 0 | 1;
};

type EncodedCall = {
  /** The call's id, made on the caller's phone; ties the signals together. */
  i: string;
  /**
   * o: offer (ringing), a: answer, e: end, r: declined, b: busy,
   * u: a new offer mid-call (renegotiation), w: the answer to it.
   */
  y: 'o' | 'a' | 'e' | 'r' | 'b' | 'u' | 'w';
  /** The WebRTC session description, for an offer or an answer. */
  s?: string;
  /** For an end: how long the call lasted, in seconds, when it was answered. */
  d?: number;
};

type EncodedLocation = {
  /** Latitude and longitude, in degrees, to five decimals (about a metre). */
  a: number;
  o: number;
  /** Horizontal accuracy in metres, as the phone reported it. */
  c?: number;
};

type EncodedFile = {
  /** The key that opens the stored object. */
  k: string;
  /** The name it had on the sender's phone. */
  n: string;
  /** Its real size in bytes, before padding. */
  s: number;
  /** Its MIME type, when the sender's phone knew it. */
  m?: string;
  /** Where it is stored, for a mailbox message (see EncodedImage.o). */
  o?: string;
  /**
   * A video message (2.2): width, height, duration in milliseconds, and a
   * tiny blurred preview as in EncodedImage.b. Kept inside the file rather
   * than as a kind of its own so that builds before 2.2, which ignore it,
   * still receive a "video.mp4" they can open.
   */
  v?: { w: number; h: number; d: number; b?: string };
};

type EncodedImage = {
  /** The key that opens the stored object. The one secret in the image. */
  k: string;
  w: number;
  h: number;
  /** A few hundred bytes of JPEG, blurred when drawn. */
  b?: string;
  /** A GIF, animated (1.22.0). Older builds show its first frame. */
  a?: 1;
  /** A sticker someone made (1.22.0): drawn without a bubble. Older builds show a photo. */
  t?: 1;
  /**
   * The stored object's name, `m/<expiry>/<random id>` (Seixo 2.0, migration
   * 0049). Absent on the old path, where the object is named after the
   * message's row; a mailbox message has no such row, so its name travels
   * here, inside the encryption, and nobody else learns it.
   */
  o?: string;
};

export type ImagePayload = {
  keyBase64: string;
  width: number;
  height: number;
  previewBase64?: string;
  animated?: boolean;
  sticker?: boolean;
  /** Stored under this name rather than the message's id (mailbox messages). */
  objectName?: string;
};

export type FilePayload = {
  keyBase64: string;
  name: string;
  size: number;
  mimeType?: string;
  objectName?: string;
  video?: VideoDetails;
};

/** A mailbox attachment's object name: its expiry in Unix seconds, then a random UUID. */
export const MAILBOX_OBJECT_NAME = /^m\/[0-9]{10}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type LocationPayload = {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
};

/**
 * `renegotiate` and `renegotiateAnswer` change a call that is already
 * connected: the other side adds or changes what it sends. Used by the demo
 * account, whose echo comes from Cloudflare's SFU and can only be sent back
 * after a second exchange (supabase/functions/demo-account).
 */
export type CallSignalKind = 'offer' | 'answer' | 'end' | 'declined' | 'busy' | 'renegotiate' | 'renegotiateAnswer';

export type CallSignal = {
  callId: string;
  kind: CallSignalKind;
  sdp?: string;
  durationSeconds?: number;
};

const CALL_KIND_CODES: Record<CallSignalKind, EncodedCall['y']> = {
  offer: 'o',
  answer: 'a',
  end: 'e',
  declined: 'r',
  busy: 'b',
  renegotiate: 'u',
  renegotiateAnswer: 'w',
};

export type MessagePayload = {
  text: string;
  replyToId?: string;
  editsMessageId?: string;
  /** Id of the message being reacted to; `text` is then the emoji, or ''. */
  reactsToMessageId?: string;
  /** Id of the message to remove from every phone. */
  deletesMessageId?: string;
  /** The sender took a screenshot of the conversation. */
  screenshot?: boolean;
  /** Base64 audio for a voice message. `text` is empty for these. */
  audioBase64?: string;
  audioDurationMs?: number;
  /** Lifetime on the devices, in seconds, when it differs from the row's. */
  localTtlSeconds?: number;
  /** A group name being announced to the members. */
  groupName?: string;
  image?: ImagePayload;
  file?: FilePayload;
  location?: LocationPayload;
  call?: CallSignal;
  /** A sticker id, "seixo1/ola". */
  sticker?: string;
  linkPreview?: LinkPreview;
  forwarded?: boolean;
  profile?: ProfilePayload;
  groupPhoto?: { photoBase64: string } | { removed: true };
  /** The sender's mailbox access key, base64 (16 bytes). Read on arrival only. */
  accessKey?: string;
  /** The group a mailbox copy belongs to. Read on arrival only. */
  groupId?: string;
  /** The id every member's copy shares. Read on arrival only. */
  sharedMessageId?: string;
  /** A message that only brings a new access key (see Encoded.j). */
  keyNotice?: boolean;
  /** The sender muted (true) or unmuted (false) this conversation (see Encoded.b). */
  quietRequest?: boolean;
};

export type ProfilePayload = { name?: string; photoBase64?: string; updatedAt: string } | { removed: true };

/**
 * Payload sizes are rounded up to a multiple of this before encryption, so
 * that a recording's length is not readable from the row size. 64 KB keeps
 * the number of distinct sizes small without wasting much on a short clip.
 */
const PADDING_BUCKET = 64 * 1024;

/**
 * The smallest size of anything else. Big enough that an ordinary message
 * (up to roughly 300 characters), a reaction, a sticker and a "muted"
 * request all come out the same, with the fields a mailbox copy carries.
 */
const SMALLEST_SIZE = 512;

/**
 * The size a payload is rounded up to: voice to a multiple of 64 KB as
 * always, anything else to 512 bytes, 1 KB, 2 KB... doubling up to 64 KB and
 * in steps of 64 KB from there. Doubling rather than one fixed step because
 * these range from a word to a profile photo: a small step would leave
 * hundreds of telling sizes, and a large one would make every "ok" weigh
 * as much as a picture.
 */
function paddedSize(size: number, isVoice: boolean): number {
  if (isVoice || size > PADDING_BUCKET) return Math.ceil(size / PADDING_BUCKET) * PADDING_BUCKET;
  let target = SMALLEST_SIZE;
  while (target < size) target *= 2;
  return target;
}

/**
 * Bytes, not characters: what the server sees is the size of the encrypted
 * UTF-8, where an accent takes two and an emoji four. Counting characters
 * would let the size still say how many of those a message has.
 */
function utf8Size(text: string): number {
  let size = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) size += 1;
    else if (code < 0x800) size += 2;
    else if (code >= 0xd800 && code < 0xdc00 && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      size += 4;
      i += 1;
    } else size += 3;
  }
  return size;
}

/** Serialises with exactly the padding that reaches the next size. Any earlier padding is replaced. */
function stringifyPadded(encoded: Encoded): string {
  const { p: _earlier, ...fields } = encoded;
  const bare = JSON.stringify({ ...fields, p: '' });
  const size = utf8Size(bare);
  const fill = paddedSize(size, typeof encoded.a === 'string') - size;
  // The empty padding is the last field, so filling it in place spares
  // serialising a recording a second time.
  return `${bare.slice(0, -2)}${'0'.repeat(fill)}"}`;
}

export function encodePayload(payload: MessagePayload): string {
  if (
    !payload.replyToId &&
    !payload.editsMessageId &&
    !payload.reactsToMessageId &&
    !payload.deletesMessageId &&
    !payload.screenshot &&
    !payload.audioBase64 &&
    !payload.localTtlSeconds &&
    payload.groupName === undefined &&
    !payload.image &&
    !payload.file &&
    !payload.location &&
    !payload.call &&
    !payload.sticker &&
    !payload.linkPreview &&
    !payload.profile &&
    !payload.groupPhoto &&
    !payload.keyNotice &&
    payload.quietRequest === undefined
  ) {
    // Unchanged wire format for the overwhelmingly common case.
    return payload.text;
  }
  const encoded: Encoded = { k: MARKER, t: payload.text };
  if (payload.replyToId) encoded.r = payload.replyToId;
  if (payload.editsMessageId) encoded.e = payload.editsMessageId;
  if (payload.reactsToMessageId) encoded.x = payload.reactsToMessageId;
  if (payload.deletesMessageId) encoded.z = payload.deletesMessageId;
  if (payload.screenshot) encoded.s = 1;
  if (payload.audioDurationMs) encoded.d = payload.audioDurationMs;
  if (payload.localTtlSeconds) encoded.l = payload.localTtlSeconds;
  if (payload.groupName !== undefined) encoded.n = payload.groupName;
  if (payload.image) {
    encoded.i = {
      k: payload.image.keyBase64,
      w: payload.image.width,
      h: payload.image.height,
      b: payload.image.previewBase64,
      a: payload.image.animated ? 1 : undefined,
      t: payload.image.sticker ? 1 : undefined,
      o: payload.image.objectName,
    };
  }

  if (payload.file) {
    encoded.f = {
      k: payload.file.keyBase64,
      n: payload.file.name,
      s: payload.file.size,
      m: payload.file.mimeType,
      o: payload.file.objectName,
      v: payload.file.video && {
        w: payload.file.video.width,
        h: payload.file.video.height,
        d: payload.file.video.durationMs,
        b: payload.file.video.previewBase64,
      },
    };
  }

  if (payload.location) {
    encoded.g = {
      a: Math.round(payload.location.latitude * 1e5) / 1e5,
      o: Math.round(payload.location.longitude * 1e5) / 1e5,
      c: payload.location.accuracyMeters !== undefined ? Math.round(payload.location.accuracyMeters) : undefined,
    };
  }

  if (payload.sticker) encoded.m = payload.sticker;
  if (payload.keyNotice) encoded.j = 1;
  if (payload.quietRequest !== undefined) encoded.b = payload.quietRequest ? 1 : 0;
  if (payload.forwarded) encoded.o = 1;
  if (payload.groupPhoto) {
    encoded.h = 'removed' in payload.groupPhoto ? { x: 1 } : { i: payload.groupPhoto.photoBase64 };
  }
  if (payload.profile) {
    encoded.q =
      'removed' in payload.profile
        ? { x: 1 }
        : { n: payload.profile.name, i: payload.profile.photoBase64, u: payload.profile.updatedAt };
  }
  if (payload.linkPreview) {
    encoded.w = {
      u: payload.linkPreview.url,
      t: payload.linkPreview.title,
      d: payload.linkPreview.description,
      s: payload.linkPreview.site,
      i: payload.linkPreview.imageBase64,
    };
  }

  if (payload.call) {
    encoded.v = {
      i: payload.call.callId,
      y: CALL_KIND_CODES[payload.call.kind],
      s: payload.call.sdp,
      d: payload.call.durationSeconds,
    };
  }

  if (!payload.audioBase64) return JSON.stringify(encoded);

  encoded.a = payload.audioBase64;
  return stringifyPadded(encoded);
}

/** 16 bytes in base64: 22 characters and the padding. */
export const ACCESS_KEY_SHAPE = /^[A-Za-z0-9+/]{21}[AQgw]==$/;

/**
 * Adds fields to a payload that is already encoded, just before it is sealed
 * for a mailbox: this account's access key, and for a group copy the group
 * and the shared message id. Done here, after encoding, because every send
 * in the app hands over a finished string, and only the transport knows
 * which path the message will take.
 *
 * This is also where the size is rounded (paddedSize), after the fields, so
 * that they count too: a group copy and a copy without the key come out the
 * same size as any other. Old builds with a mailbox (2.0, 2.1) skip the
 * padding field like any they do not know. The old conversation path does
 * not come through here and stays as it was: it goes away with release B.
 */
export function withMailboxFields(
  raw: string,
  // Optional: a copy for someone this person blocked carries no key (step 6).
  fields: { accessKey?: string; groupId?: string; sharedMessageId?: string },
): string {
  let encoded: Encoded | null = null;
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as Partial<Encoded>;
      if (parsed?.k === MARKER && typeof parsed.t === 'string') encoded = parsed as Encoded;
    } catch {
      // Plain text that starts with a brace: wrapped below like any text.
    }
  }
  encoded ??= { k: MARKER, t: raw };
  const extended: Encoded = { ...encoded };
  if (fields.accessKey) extended.y = fields.accessKey;
  if (fields.groupId) extended.c = fields.groupId;
  if (fields.sharedMessageId) extended.u = fields.sharedMessageId;
  return stringifyPadded(extended);
}

/** The group id and shared message id of a mailbox copy, without decoding the rest. */
export function readMailboxFields(raw: string): { groupId?: string; sharedMessageId?: string } {
  const { groupId, sharedMessageId } = decodePayload(raw);
  return { groupId, sharedMessageId };
}

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function decodePayload(raw: string): MessagePayload {
  // Cheap guard before attempting a parse: the vast majority of messages are
  // plain text and would only make JSON.parse throw.
  if (!raw.startsWith('{')) return { text: raw };

  try {
    const parsed = JSON.parse(raw) as Partial<Encoded>;
    if (parsed?.k !== MARKER || typeof parsed.t !== 'string') {
      return { text: raw };
    }
    return {
      text: parsed.t,
      replyToId: typeof parsed.r === 'string' ? parsed.r : undefined,
      editsMessageId: typeof parsed.e === 'string' ? parsed.e : undefined,
      reactsToMessageId: typeof parsed.x === 'string' ? parsed.x : undefined,
      deletesMessageId: typeof parsed.z === 'string' ? parsed.z : undefined,
      screenshot: parsed.s === 1 ? true : undefined,
      audioBase64: typeof parsed.a === 'string' ? parsed.a : undefined,
      audioDurationMs: typeof parsed.d === 'number' ? parsed.d : undefined,
      localTtlSeconds: typeof parsed.l === 'number' ? parsed.l : undefined,
      groupName: typeof parsed.n === 'string' ? parsed.n : undefined,
      image: decodeImage(parsed.i),
      file: decodeFile(parsed.f),
      location: decodeLocation(parsed.g),
      call: decodeCall(parsed.v),
      linkPreview: decodeLinkPreview(parsed.w),
      forwarded: parsed.o === 1 ? true : undefined,
      profile: decodeProfile(parsed.q),
      groupPhoto: decodeGroupPhoto(parsed.h),
      accessKey: typeof parsed.y === 'string' && ACCESS_KEY_SHAPE.test(parsed.y) ? parsed.y : undefined,
      groupId: typeof parsed.c === 'string' && UUID_SHAPE.test(parsed.c) ? parsed.c : undefined,
      sharedMessageId: typeof parsed.u === 'string' && UUID_SHAPE.test(parsed.u) ? parsed.u : undefined,
      keyNotice: parsed.j === 1 ? true : undefined,
      quietRequest: parsed.b === 1 ? true : parsed.b === 0 ? false : undefined,
      sticker: typeof parsed.m === 'string' && /^[a-z0-9-]{1,32}\/[a-z0-9-]{1,32}$/.test(parsed.m) ? parsed.m : undefined,
    };
  } catch {
    // Genuinely just a message that starts with a brace.
    return { text: raw };
  }
}

/**
 * Accepts an image reference only if every field is the right kind of thing.
 * Anything half-formed is treated as no image at all: a message that claims a
 * picture and cannot say how to open it is better shown as its fallback text.
 */
function decodeImage(raw: unknown): ImagePayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const image = raw as Partial<EncodedImage>;
  if (
    typeof image.k !== 'string' ||
    typeof image.w !== 'number' ||
    typeof image.h !== 'number' ||
    image.w <= 0 ||
    image.h <= 0
  ) {
    return undefined;
  }
  return {
    keyBase64: image.k,
    width: image.w,
    height: image.h,
    previewBase64: typeof image.b === 'string' ? image.b : undefined,
    animated: image.a === 1 ? true : undefined,
    sticker: image.t === 1 ? true : undefined,
    objectName: typeof image.o === 'string' && MAILBOX_OBJECT_NAME.test(image.o) ? image.o : undefined,
  };
}

/**
 * Same rule as images: a file reference is accepted only whole. A name is
 * required to be non-empty text; it is cleaned again on the phone before it
 * becomes a file name (the native module keeps only a last path component).
 */
function decodeFile(raw: unknown): FilePayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const file = raw as Partial<EncodedFile>;
  if (
    typeof file.k !== 'string' ||
    typeof file.n !== 'string' ||
    !file.n.trim() ||
    typeof file.s !== 'number' ||
    file.s < 0
  ) {
    return undefined;
  }
  return {
    keyBase64: file.k,
    name: file.n.trim().slice(0, 200),
    size: file.s,
    mimeType: typeof file.m === 'string' ? file.m : undefined,
    objectName: typeof file.o === 'string' && MAILBOX_OBJECT_NAME.test(file.o) ? file.o : undefined,
    video: decodeVideo(file.v),
  };
}

/**
 * Half-formed details leave an ordinary file, which can still be opened. The
 * sides are bounded because they decide the size of the bubble, and the
 * preview because it is drawn without asking.
 */
function decodeVideo(raw: unknown): VideoDetails | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { w, h, d, b } = raw as Record<string, unknown>;
  const side = (value: unknown): value is number => typeof value === 'number' && value >= 1 && value <= 8192;
  if (!side(w) || !side(h) || typeof d !== 'number' || !(d >= 0 && d <= 3_600_000)) return undefined;
  return {
    width: w,
    height: h,
    durationMs: d,
    previewBase64: typeof b === 'string' && b.length <= 8_000 && /^[A-Za-z0-9+/=]+$/.test(b) ? b : undefined,
  };
}

/** A location is accepted only with real coordinates in range. */
function decodeLocation(raw: unknown): LocationPayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const location = raw as Partial<EncodedLocation>;
  if (
    typeof location.a !== 'number' ||
    typeof location.o !== 'number' ||
    !Number.isFinite(location.a) ||
    !Number.isFinite(location.o) ||
    Math.abs(location.a) > 90 ||
    Math.abs(location.o) > 180
  ) {
    return undefined;
  }
  return {
    latitude: location.a,
    longitude: location.o,
    accuracyMeters:
      typeof location.c === 'number' && Number.isFinite(location.c) && location.c >= 0 ? location.c : undefined,
  };
}

/** A call signal is accepted only whole: an id and a kind this build knows. */
function decodeCall(raw: unknown): CallSignal | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const call = raw as Partial<EncodedCall>;
  if (typeof call.i !== 'string' || !call.i || call.i.length > 64) return undefined;
  const kind = (Object.keys(CALL_KIND_CODES) as CallSignalKind[]).find((k) => CALL_KIND_CODES[k] === call.y);
  if (!kind) return undefined;
  if (
    (kind === 'offer' || kind === 'answer' || kind === 'renegotiate' || kind === 'renegotiateAnswer') &&
    typeof call.s !== 'string'
  ) {
    return undefined;
  }
  return {
    callId: call.i,
    kind,
    sdp: typeof call.s === 'string' ? call.s : undefined,
    durationSeconds:
      typeof call.d === 'number' && Number.isFinite(call.d) && call.d >= 0 ? Math.round(call.d) : undefined,
  };
}

/**
 * A link preview is accepted only for an https link with a title, within
 * sizes the sender's phone would have produced. Anything else is dropped and
 * the message shows as its plain text.
 */
function decodeLinkPreview(raw: unknown): LinkPreview | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const w = raw as Partial<NonNullable<Encoded['w']>>;
  if (typeof w.u !== 'string' || !w.u.startsWith('https://') || w.u.length > 2048) return undefined;
  if (typeof w.t !== 'string' || !w.t.trim()) return undefined;
  return {
    url: w.u,
    title: w.t.slice(0, 200),
    description: typeof w.d === 'string' ? w.d.slice(0, 300) : undefined,
    site: typeof w.s === 'string' ? w.s.slice(0, 80) : undefined,
    imageBase64: typeof w.i === 'string' && w.i.length <= 80_000 && /^[A-Za-z0-9+/=]+$/.test(w.i) ? w.i : undefined,
  };
}

/**
 * A profile is accepted only within the sizes the sender's app makes: a name
 * of at most 40 characters and a photo of at most 160 000 base64 characters
 * (a 512 px JPEG, profile/profilePhoto.ts, with room to spare).
 */
function decodeProfile(raw: unknown): ProfilePayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const p = raw as { n?: unknown; i?: unknown; u?: unknown; x?: unknown };
  if (p.x === 1) return { removed: true };
  if (typeof p.u !== 'string' || Number.isNaN(Date.parse(p.u))) return undefined;
  const name = typeof p.n === 'string' ? p.n.replace(/\s+/g, ' ').trim().slice(0, 40) : undefined;
  const photoBase64 =
    typeof p.i === 'string' && p.i.length <= 160_000 && /^[A-Za-z0-9+/=]+$/.test(p.i) ? p.i : undefined;
  if (!name && !photoBase64) return { removed: true };
  return { name: name || undefined, photoBase64, updatedAt: p.u };
}

/** A group photo within the size the owner's app makes, or its removal. */
function decodeGroupPhoto(raw: unknown): { photoBase64: string } | { removed: true } | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const h = raw as { i?: unknown; x?: unknown };
  if (h.x === 1) return { removed: true };
  if (typeof h.i === 'string' && h.i.length <= 160_000 && /^[A-Za-z0-9+/=]+$/.test(h.i)) {
    return { photoBase64: h.i };
  }
  return undefined;
}
