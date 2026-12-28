import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { supabase } from './supabaseClient';
import { sealedSenderAvailable } from '../crypto';
import { getOwnAccessKey } from './mailbox';
import { rememberPeerAccessKey } from './peerAccessKeys';

/**
 * Single-use invites (supabase/migrations/0037_invites.sql).
 *
 * The code is made here and never sent to the server when the invite is
 * created: only its SHA-256 is. It travels in the link after the "#", which no
 * browser sends to any server, and reaches the server once, when the friend
 * redeems it. The code is also kept on this phone, so the invite can be
 * shared again from the list; the server could not give it back.
 *
 * Seixo 2.0 (decision D3): the link also carries the inviter's mailbox
 * access key, after a dot: `#<code>.<key>`. The key never reaches the
 * server either (it is after the "#", and only the code is redeemed), and
 * with it the friend's first message is already sealed, so the server never
 * learns who the inviter's new contact is from the messages. A build
 * without mailboxes reads up to the dot and redeems the code as before.
 */

/**
 * Where invite links point. A page there opens Seixo when it is installed
 * (universal link, see app.json associatedDomains and the site's
 * apple-app-site-association) and explains how to get it when it is not.
 */
export const INVITE_BASE_URL = 'https://xeixos-corp.github.io/c/#';

/**
 * What goes out with an invite link. English for everyone, and not in the
 * locale files on purpose (Bruno, 2026-12-22): only the sender's language is
 * known here, so a Portuguese phone was inviting Spanish speakers in
 * Portuguese. The page behind the link uses the reader's own language.
 */
export function inviteMessage(link: string): string {
  return `Let's talk on Seixo: ${link}`;
}

const CODES_KEY = 'invites.codes.v1';

/**
 * Finds an invite in a link or pasted text, or returns null. What comes back
 * is the whole token, the code and the key when there is one; only
 * redeemInvite takes it apart.
 */
export function findInviteCode(text: string): string | null {
  const match =
    /(?:https:\/\/xeixos-corp\.github\.io\/c\/?#|seixo(?:-dev)?:\/\/invite\/?#?)([A-Za-z0-9_-]{16,64}(?:\.[A-Za-z0-9_-]{22})?)/.exec(
      text,
    );
  return match ? match[1] : null;
}

export function inviteLink(code: string): string {
  return INVITE_BASE_URL + code;
}

/** 16 bytes: standard base64 with padding to and from the link's base64url. */
function keyToLink(accessKey: string): string {
  return accessKey.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function keyFromLink(part: string): string {
  return `${part.replace(/-/g, '+').replace(/_/g, '/')}==`;
}

/**
 * The link to share for an invite, with this account's current access key
 * when this build has a mailbox. Built at the moment of sharing rather than
 * stored with the code, so a key made new since (after a block) is the one
 * that goes out.
 */
export async function shareableInviteLink(code: string): Promise<string> {
  if (!sealedSenderAvailable()) return inviteLink(code);
  try {
    return inviteLink(`${code}.${keyToLink(await getOwnAccessKey())}`);
  } catch (error) {
    // Without the key the invite still works; the first message goes
    // identified instead of sealed.
    console.warn('[invites] sharing without the access key', error);
    return inviteLink(code);
  }
}

export type MyInvite = {
  id: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  /** Present only if this phone still has the code, for sharing it again. */
  code?: string;
};

/** Base64url without padding, written out rather than relying on btoa in Hermes. */
function base64Url(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += alphabet[(n >> 18) & 63] + alphabet[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += alphabet[(n >> 6) & 63];
    if (i + 2 < bytes.length) out += alphabet[n & 63];
  }
  return out;
}

async function readCodes(): Promise<Record<string, string>> {
  try {
    const raw = await AsyncStorage.getItem(CODES_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

async function writeCodes(codes: Record<string, string>): Promise<void> {
  try {
    await AsyncStorage.setItem(CODES_KEY, JSON.stringify(codes));
  } catch {
    // Losing a code only means that invite cannot be shared again.
  }
}

/** Thrown when the account already has 20 open invites. */
export class TooManyInvitesError extends Error {}

/** Creates an invite and returns its code and link. */
export async function createInvite(): Promise<{ id: string; code: string; link: string }> {
  const code = base64Url(Crypto.getRandomBytes(16));
  const hashHex = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, code, {
    encoding: Crypto.CryptoEncoding.HEX,
  });
  const { data, error } = await supabase.rpc('create_invite', { code_hash: `\\x${hashHex}` });
  if (error) {
    if (error.message.includes('too many open invites')) throw new TooManyInvitesError();
    throw new Error(error.message);
  }
  const row = (Array.isArray(data) ? data[0] : data) as { id: string } | undefined;
  if (!row?.id) throw new Error('invite not created');
  const codes = await readCodes();
  codes[row.id] = code;
  await writeCodes(codes);
  return { id: row.id, code, link: await shareableInviteLink(code) };
}

/** This account's invites, newest first, with the codes this phone kept. */
export async function listMyInvites(): Promise<MyInvite[]> {
  const { data, error } = await supabase
    .from('invites')
    .select('id, created_at, expires_at, used_at')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  const codes = await readCodes();
  const rows = (data ?? []) as { id: string; created_at: string; expires_at: string; used_at: string | null }[];
  // Forget codes whose invites are gone from the server.
  const alive = new Set(rows.map((row) => row.id));
  const kept = Object.fromEntries(Object.entries(codes).filter(([id]) => alive.has(id)));
  if (Object.keys(kept).length !== Object.keys(codes).length) await writeCodes(kept);
  return rows.map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    usedAt: row.used_at,
    code: row.used_at ? undefined : kept[row.id],
  }));
}

export async function cancelInvite(id: string): Promise<void> {
  const { error } = await supabase.from('invites').delete().eq('id', id);
  if (error) throw new Error(error.message);
  const codes = await readCodes();
  delete codes[id];
  await writeCodes(codes);
}

/** The reasons an invite can be refused, each with its own message. */
export type RedeemFailure = 'notValid' | 'own' | 'blocked';

export class RedeemError extends Error {
  constructor(readonly reason: RedeemFailure) {
    super(reason);
  }
}

/**
 * Uses an invite and returns the inviter's account id. Only the code goes
 * to the server; the access key, when the link had one, is kept here.
 */
export async function redeemInvite(token: string): Promise<string> {
  const [code, keyPart] = token.split('.');
  const { data, error } = await supabase.rpc('redeem_invite', { code });
  if (error) {
    if (error.message.includes('own invite')) throw new RedeemError('own');
    if (error.message.includes('blocked')) throw new RedeemError('blocked');
    if (error.message.includes('invite not valid')) throw new RedeemError('notValid');
    throw new Error(error.message);
  }
  if (typeof data !== 'string') throw new RedeemError('notValid');
  if (keyPart) {
    // Kept only once the server has confirmed whose invite it is: the key
    // belongs to the account the code names, not to whatever the link said.
    await rememberPeerAccessKey(data, keyFromLink(keyPart)).catch((error) =>
      console.warn('[invites] could not keep the access key', error),
    );
  }
  return data;
}
