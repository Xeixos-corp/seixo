import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Who asked this phone to deliver to them silently (Seixo 2.0, decision D6).
 *
 * Muting used to be a flag on the server's channel row, and the server
 * skipped the push. A mailbox delivery carries no conversation, so the
 * server cannot tell which one to skip. Instead, the person who mutes tells
 * the others in that conversation (inside the encryption, payload `b`), and
 * their phones mark what they send there as silent. The server sees a
 * silent flag, as it always has, and still not which conversation it is.
 *
 * Kept per conversation: a one-to-one by the person, a group by its id and
 * the member, so muting a group does not silence that person's direct
 * messages, nor the other way round. In AsyncStorage: a preference others
 * expressed, nothing secret, and wiped with the rest on a panic wipe.
 */
const STORAGE_KEY = 'seixo.quietRequests.v1';

type Stored = {
  direct: Record<string, true>;
  groups: Record<string, Record<string, true>>;
  /**
   * The other side: whom this phone has told that it muted a conversation,
   * as `<conversation>:<person>`. A conversation muted before 2.0 was muted
   * only by the server's flag; when someone in it starts delivering through
   * a mailbox they must be told once, or notifications would come back.
   */
  told?: Record<string, true>;
};

let state: Stored | null = null;
let loading: Promise<Stored> | null = null;

async function load(): Promise<Stored> {
  if (state) return state;
  loading ??= AsyncStorage.getItem(STORAGE_KEY)
    .then((raw) => {
      const parsed = raw ? (JSON.parse(raw) as Partial<Stored>) : {};
      state = { direct: parsed.direct ?? {}, groups: parsed.groups ?? {}, told: parsed.told ?? {} };
      return state;
    })
    .catch(() => {
      state = { direct: {}, groups: {} };
      return state;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

async function save(): Promise<void> {
  if (state) await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => {});
}

/** Records what `sender` asked for, in a group or one to one. */
export async function noteQuietRequest(sender: string, quiet: boolean, groupId?: string): Promise<void> {
  const s = await load();
  if (groupId) {
    const members = (s.groups[groupId] ??= {});
    if (quiet) members[sender] = true;
    else delete members[sender];
    if (Object.keys(members).length === 0) delete s.groups[groupId];
  } else if (quiet) {
    s.direct[sender] = true;
  } else {
    delete s.direct[sender];
  }
  await save();
}

/** Whether a one-to-one delivery to this person should be silent. */
export async function wantsQuietDirect(peerUserId: string): Promise<boolean> {
  return (await load()).direct[peerUserId] === true;
}

/** The members of this group who asked for silent deliveries. */
export async function quietMembersOf(groupId: string): Promise<Set<string>> {
  return new Set(Object.keys((await load()).groups[groupId] ?? {}));
}

/** Whether this person has already been told that this phone muted the conversation. */
export async function toldQuiet(conversationId: string, person: string): Promise<boolean> {
  return (await load()).told?.[`${conversationId}:${person}`] === true;
}

/** Records that they were told (`quiet`), or forgets everyone told here (unmuted). */
export async function noteToldQuiet(conversationId: string, people: string[], quiet: boolean): Promise<void> {
  const s = await load();
  const told = (s.told ??= {});
  if (quiet) {
    for (const person of people) told[`${conversationId}:${person}`] = true;
  } else {
    for (const key of Object.keys(told)) if (key.startsWith(`${conversationId}:`)) delete told[key];
  }
  await save();
}

/** Account deleted. */
export async function forgetQuietRequests(): Promise<void> {
  state = { direct: {}, groups: {} };
  await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
}
