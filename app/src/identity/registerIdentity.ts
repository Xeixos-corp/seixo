import { AppState } from 'react-native';
import { startCallKitBridge } from '../calls/callManager';
import { upsertVoipToken, androidCallToken } from '../calls/callPush';
import { backfillAcceptCalls } from '../store/conversationsStore';
import { getVoipToken } from '../../modules/calls-expo/src';
import {
  initSignalDevice,
  generatePrekeyBundle,
  generateExtraOneTimePrekeys,
  identityPublicKeyBase64,
} from '../crypto';
import {
  NoIdentityError,
  signInAnonymouslyIfNeeded,
  upsertMyIdentity,
  publishPrekeyBundle,
  countMyOneTimePrekeys,
  insertOneTimePrekeys,
  LOCAL_ONE_TIME_PREKEY_ID,
  LOCAL_SIGNED_PREKEY_ID,
  LOCAL_KYBER_PREKEY_ID,
  EXTRA_ONE_TIME_PREKEY_IDS,
} from '../transport/identities';
import {
  subscribeToMyNewMemberships,
  fetchChannelKind,
  fetchChannelMembers,
  fetchMyChannelsDetailed,
} from '../transport/channels';
import { fetchBlockedPeerIds } from '../transport/blocking';
import { supabase } from '../transport/supabaseClient';
import { markAccountActive } from './lastActive';
import { setCurrentUserId } from './currentUser';
import { rotatePrekeysIfDue } from './rotatePrekeys';
import { useConversationsStore, DEFAULT_TTL_SECONDS } from '../store/conversationsStore';
import { useBlockedPeersStore } from '../store/blockedPeersStore';
import { loadPrekeyAllocation, savePrekeyAllocation } from './prekeyState';
import { startInboxSync } from '../messaging/inboxSync';

// Replenish once the published pool drops to this, in batches of this size.
// Small enough that a peer is unlikely to find the pool empty, large enough
// not to hit the server on every launch.
const REPLENISH_BELOW = 5;
const REPLENISH_BATCH = 20;

/**
 * Tops up the published one-time prekeys when they run low, always with ids
 * that have never been used before.
 *
 * Never regenerates an existing id: a peer may already hold the public half
 * of one and not have sent with it yet, and replacing the private key would
 * make that message permanently undecryptable.
 *
 * Deliberately non-fatal. This runs after the identity is otherwise usable,
 * and a failure here (offline, say) must not fail registration -- doRegister
 * failing clears the memo and the whole app retries, which is a far worse
 * outcome than a pool that gets topped up on the next launch instead.
 */
async function replenishOneTimePrekeysIfLow(userId: string, nextId: number): Promise<void> {
  try {
    const remaining = await countMyOneTimePrekeys(userId);
    if (remaining > REPLENISH_BELOW) return;

    const ids = Array.from({ length: REPLENISH_BATCH }, (_, i) => nextId + i);
    const prekeys = generateExtraOneTimePrekeys(ids);
    await insertOneTimePrekeys(userId, prekeys);
    await savePrekeyAllocation({ userId, nextId: nextId + REPLENISH_BATCH });
  } catch (error) {
    console.error('[registerIdentity] could not replenish one-time prekeys', error);
  }
}

export type RegisteredIdentity = {
  userId: string;
  identityPublicKeyBase64: string;
};

// Memoized so registerIdentity() is safe to call from multiple places without
// generating a second identity or re-publishing twice concurrently. A failure
// clears the memo so the next call retries instead of replaying a stale
// rejection.
let registerPromise: Promise<RegisteredIdentity> | null = null;

/**
 * Loads this device's identity, finishing its registration if needed.
 *
 * Never creates an account unless `allowCreate` is set -- and the only caller
 * that sets it is the onboarding screen's "Create identity" button. Without an
 * identity, every other caller gets a NoIdentityError instead.
 *
 * The default used to be the opposite, and accounts kept being created that
 * nobody asked for: at launch (fixed in 1.7.0), from the notification prompt
 * (fixed in 1.8.0), and after deleting an account. That last one was found on
 * 2026-09-11 in the auth logs, with a signup 180 ms after the deletion: the
 * conversation list, still mounted under Settings, emptied when the account's
 * data was cleared, its empty state showed the "My ID" card, and the card asked
 * for an identity with no session left. Fixing call sites one at a time kept
 * missing one, so the default changed instead.
 */
export function registerIdentity(options: { allowCreate?: boolean } = {}): Promise<RegisteredIdentity> {
  const allowCreate = options.allowCreate === true;
  if (registerPromise && allowCreate) {
    // A call already in flight that may not create could be about to fail only
    // because there is no identity yet. That must not fail the one call that
    // is allowed to create one.
    return registerPromise.catch((error) =>
      error instanceof NoIdentityError ? registerIdentity({ allowCreate: true }) : Promise.reject(error),
    );
  }
  if (!registerPromise) {
    registerPromise = doRegister(allowCreate).catch((error) => {
      registerPromise = null;
      throw error;
    });
  }
  return registerPromise;
}

/**
 * Resumes an identity this device already has, and does nothing at all if it
 * has none.
 *
 * The distinction matters at launch. registerIdentity() used to create an
 * account when there was no session, so calling it on every launch meant a fresh
 * install had signed up before the first screen appeared -- which left
 * someone restoring a backup already holding a different, brand new identity,
 * with no way to get to the one they came back for. Creating an account is
 * now something the user does on purpose, from the onboarding screen.
 */
export async function resumeIdentityIfRegistered(): Promise<RegisteredIdentity | null> {
  const { data } = await supabase.auth.getSession();
  if (!data.session?.user) return null;
  return registerIdentity();
}

/**
 * Clears the memoized registration so the next registerIdentity() call
 * actually re-registers instead of returning the old (now-deleted)
 * identity. Used by identity/deleteAccount.ts after wiping local state.
 */
export function resetRegisteredIdentity(): void {
  registerPromise = null;
}

async function doRegister(allowCreate: boolean): Promise<RegisteredIdentity> {
  const userId = await signInAnonymouslyIfNeeded({ allowCreate });
  await initSignalDevice(userId, 1);

  // Publishing is a first-run action, not a per-launch one.
  //
  // This used to regenerate ids 1..20 and republish on *every* launch, which
  // silently destroyed messages: a peer claims the public half of one-time
  // prekey N and sends; before that message is decrypted (which only happens
  // when its conversation is opened) this device restarts, regenerates N with
  // a different key, and the private half that would have opened it is gone.
  // The message can never be read -- and nothing reports it, because from the
  // outside it just looks like a message that failed to decrypt.
  //
  // The signed and Kyber prekeys had the same problem: same fixed ids,
  // regenerated each launch. Not rotating them is a known gap (see
  // docs/threat-model.md); rotating them in a way that breaks sessions
  // already in flight was worse than not rotating at all.
  const allocation = await loadPrekeyAllocation(userId);

  if (!allocation) {
    const bundle = generatePrekeyBundle(
      LOCAL_ONE_TIME_PREKEY_ID,
      LOCAL_SIGNED_PREKEY_ID,
      LOCAL_KYBER_PREKEY_ID,
    );
    const extraOneTimePrekeys = generateExtraOneTimePrekeys(EXTRA_ONE_TIME_PREKEY_IDS);

    await upsertMyIdentity(userId, bundle.identityKeyBase64, bundle.registrationId);
    await publishPrekeyBundle(userId, bundle, extraOneTimePrekeys);
    await savePrekeyAllocation({
      userId,
      nextId: Math.max(LOCAL_ONE_TIME_PREKEY_ID, ...EXTRA_ONE_TIME_PREKEY_IDS) + 1,
      // The bundle just published is the first entry in the rotation history,
      // so its age is known and it can be rotated out on schedule.
      signedPrekeys: [
        {
          signedId: LOCAL_SIGNED_PREKEY_ID,
          kyberId: LOCAL_KYBER_PREKEY_ID,
          createdAt: new Date().toISOString(),
        },
      ],
      nextSignedId: Math.max(LOCAL_SIGNED_PREKEY_ID, LOCAL_KYBER_PREKEY_ID) + 1,
    });

    await finishRegistration(userId);
    return { userId, identityPublicKeyBase64: bundle.identityKeyBase64 };
  }

  // Already published for this identity: leave every existing key alone and
  // just top the pool up if peers have been claiming from it.
  await replenishOneTimePrekeysIfLow(userId, allocation.nextId);
  // Bounds how far back a stolen signed prekey reaches. Non-fatal.
  await rotatePrekeysIfDue(userId);

  const publicKey = identityPublicKeyBase64();
  await finishRegistration(userId);
  return { userId, identityPublicKeyBase64: publicKey };
}

/**
 * Brings the local conversation list in line with the server: adds what the
 * server has and this phone does not (someone started a conversation, or
 * accepted an invite, while the app was away or the realtime connection was
 * down) and drops what the server no longer has.
 *
 * It used to run once per launch only, which left a conversation started by
 * someone else invisible until the app was closed and opened again whenever
 * the realtime event was missed. Found on 2026-11-21 while testing invites:
 * the inviter's phone never showed the conversation the invite had opened.
 * Now it also runs whenever the app comes back to the foreground.
 */
export async function reconcileConversations(userId: string): Promise<void> {
  try {
    const serverChannels = await fetchMyChannelsDetailed(userId);
    const { addConversation, setGroupMembers, setConversationMuted, setConversationKind, hasConversation, hasReconciled } =
      useConversationsStore.getState();
    // A conversation the server has and this phone does not is one someone
    // started while the app was closed -- except on the very first reconcile,
    // where everything is unknown because the phone is new or was restored
    // from a backup, and marking all of it as waiting would be noise.
    const isNewArrival = (channelId: string) => hasReconciled === true && !hasConversation(channelId);
    serverChannels.forEach(({ channelId, kind, ownerId, memberIds, muted }) => {
      const awaitingFirstOpen = isNewArrival(channelId) || undefined;
      if (kind === 'group') {
        addConversation({
          awaitingFirstOpen,
          channelId,
          // A group has no single peer. Kept as the empty string rather than
          // made optional, so every existing code path that reads it gets
          // something harmless instead of undefined.
          peerUserId: '',
          ttlSeconds: DEFAULT_TTL_SECONDS,
          isGroup: true,
          memberIds,
          ownerId: ownerId ?? undefined,
        });
        // Membership changes while this device was away, so it is refreshed
        // on every launch rather than only when the group is first seen.
        // Repairs a group this device once recorded as a direct
        // conversation, which addConversation alone would never revisit.
        setConversationKind(channelId, { isGroup: true, peerUserId: '', ownerId: ownerId ?? undefined });
        setGroupMembers(channelId, memberIds);
        // The server decides this one: it is what sends the notifications,
        // and a device restored from a backup has no local copy of it.
        setConversationMuted(channelId, muted);
        return;
      }
      const peerUserId = memberIds.find((id) => id !== userId);
      if (!peerUserId) return;
      // Started by someone else while away: calls from them do not ring until
      // a message has been exchanged (conversationsStore, `talked`).
      addConversation({
        channelId,
        peerUserId,
        ttlSeconds: DEFAULT_TTL_SECONDS,
        awaitingFirstOpen,
        talked: awaitingFirstOpen ? false : undefined,
      });
      setConversationKind(channelId, { isGroup: false, peerUserId });
      setConversationMuted(channelId, muted);
    });

    // And drop what the server no longer has. A group deleted by its owner,
    // or a channel purged for sitting empty past its messages' expiry, would
    // otherwise linger as a conversation that can never receive anything
    // again.
    //
    // Only ever runs when the fetch above succeeded: a network failure throws
    // and lands in the catch, so a bad connection can never be read as "the
    // server has nothing" and wipe every conversation on the device.
    const live = new Set(serverChannels.map((channel) => channel.channelId));
    const { conversations, removeConversation } = useConversationsStore.getState();
    conversations
      // A conversation the mailbox carries (Seixo 2.0) is kept even when the
      // server's channel is gone: that is expected once both phones use
      // their mailboxes. See `local` in conversationsStore.
      .filter((conversation) => !live.has(conversation.channelId) && !conversation.local)
      .forEach((conversation) => removeConversation(conversation.channelId));
    useConversationsStore.getState().setHasReconciled();
  } catch (error) {
    console.error('[registerIdentity] failed to reconcile channels', error);
  }
}

let foregroundSubscription: { remove: () => void } | null = null;
let lastForegroundReconcile = 0;

/** Re-runs the reconcile when the app returns to the foreground, at most every 10 s. */
function reconcileWhenForegrounded(userId: string): void {
  foregroundSubscription?.remove();
  foregroundSubscription = AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    const now = Date.now();
    if (now - lastForegroundReconcile < 10_000) return;
    lastForegroundReconcile = now;
    void reconcileConversations(userId);
  });
}

/** The parts of registration that run whether or not keys were just published. */
async function finishRegistration(userId: string): Promise<void> {
  // Recorded before anything else here: group message ingest needs it
  // synchronously, and cannot wait on this function to finish.
  setCurrentUserId(userId);


  const blockedPeerIds = await fetchBlockedPeerIds(userId);
  useBlockedPeersStore.getState().setBlockedPeerIds(blockedPeerIds);

  // Keeps the account out of the abandoned-account purge. Fire-and-forget:
  // it must never delay or fail startup.
  void markAccountActive(userId);

  // Reconcile against the server before subscribing. The subscription below
  // only ever reports *new* memberships, so anything already on the server but
  // missing locally would stay invisible forever -- see fetchMyChannels.
  // Non-fatal: a failure here costs a conversation being absent until the next
  // reconcile, which is not worth blocking startup over.
  await reconcileConversations(userId);
  reconcileWhenForegrounded(userId);

  // Seixo 2.0: the mailbox, beside the old conversations. After the
  // reconcile, so a message from a known contact lands in the conversation
  // the phone already has with them.
  startInboxSync(userId);

  // Voice calls: iOS's call screen, and the token that lets a closed app ring.
  // The token can arrive before this point (it is requested at launch) or
  // after; both paths publish it. Failure only means calls ring when the app
  // is open, so it never blocks anything.
  const publishVoipToken = (token: string) => {
    upsertVoipToken(userId, token).catch((error) => console.warn('[calls] could not store VoIP token', error));
  };
  startCallKitBridge(publishVoipToken);
  const knownToken = getVoipToken();
  if (knownToken) publishVoipToken(knownToken);
  // Android: the Firebase token in its place, and calls accepted in the
  // conversations already talked in (see backfillAcceptCalls).
  void androidCallToken().then((token) => {
    if (token) publishVoipToken(token);
  });
  void backfillAcceptCalls();

  // Detect conversations other people start with us (the receiving side of
  // createDirectChannel — see app/src/transport/channels.ts).
  subscribeToMyNewMemberships(userId, async (channelId) => {
    try {
      // Asking "who is the other person" only makes sense in a two-person
      // conversation, so which kind of channel this is has to be settled
      // first.
      const members = await fetchChannelMembers(channelId);
      const others = members.filter((id) => id !== userId);

      // The server is asked which kind of channel this is, rather than it
      // being guessed from the member count. A group of two people counts
      // exactly like a conversation between two people -- and being wrong
      // about that is not cosmetic: a group marked as direct sends a single
      // envelope where the others expect one copy per member, so every
      // message this device sent to that group arrived undecryptable and was
      // dropped in silence. Reported 2026-09-22: one side saw the other's
      // messages, the other only the notifications.
      const channel = await fetchChannelKind(channelId);
      const isGroup = channel ? channel.kind === 'group' : members.length > 2 || others.length === 0;

      if (isGroup) {
        useConversationsStore.getState().addConversation({
          channelId,
          peerUserId: '',
          ttlSeconds: DEFAULT_TTL_SECONDS,
          isGroup: true,
          memberIds: members,
          ownerId: channel?.ownerId ?? undefined,
          // Arrived while the app was open, so it is new by definition. On
          // the side that created it this may win the race against
          // startConversation/group creation; opening it, which they do
          // straight away, clears the mark.
          awaitingFirstOpen: true,
        });
        return;
      }

      // A direct channel with nobody else in it: nothing to show, and
      // nothing that could be sent anywhere.
      if (others.length === 0) return;

      useConversationsStore.getState().addConversation({
        channelId,
        peerUserId: others[0],
        ttlSeconds: DEFAULT_TTL_SECONDS,
        awaitingFirstOpen: true,
        // As above. On the side that started it this may win the race
        // against startConversation, which marks it talked straight after.
        talked: false,
      });
    } catch (error) {
      console.error('[registerIdentity] failed to resolve new channel membership', error);
    }
  });
}
