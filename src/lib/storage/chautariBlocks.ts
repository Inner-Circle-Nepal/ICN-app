import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Chautari participants this reader has blocked.
 *
 * Kept on the device: blocking is the reader's own choice about what they
 * hear and read (audio and chat messages), so it needs no server round trip
 * and works in every room. The key is the LiveKit identity, which is the
 * Clerk user id the token endpoint assigns, so a block follows the person
 * between rooms and survives a display-name change.
 *
 * Version 2 also keeps who they were when blocked (name, @username,
 * picture) for the "Blocked people" list in Settings. Version 1 stored ids
 * only; those are carried over with no name and shown as "Someone you
 * blocked" (there is no public lookup from a Clerk id to a profile).
 */

export interface BlockedPerson {
  identity: string;
  name: string | null;
  username: string | null;
  avatarUrl: string | null;
  /** ISO time; null for blocks carried over from version 1. */
  blockedAt: string | null;
}

const KEY = "icn-chautari-blocked-v2";
const LEGACY_KEY = "icn-chautari-blocked-v1";

/* ---------------------------------------------------------------- parsing */

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

/** Defensive: storage may hold anything an older or broken build wrote. */
export function parseBlockedPeople(raw: string | null): BlockedPerson[] | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const people: BlockedPerson[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const o = item as Record<string, unknown>;
      const identity = str(o.identity);
      if (!identity || seen.has(identity)) continue;
      seen.add(identity);
      people.push({
        identity,
        name: str(o.name),
        username: str(o.username),
        avatarUrl: str(o.avatarUrl),
        blockedAt: str(o.blockedAt),
      });
    }
    return people;
  } catch {
    return [];
  }
}

/** Version 1: a JSON array of identities. */
export function fromLegacy(raw: string | null): BlockedPerson[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const ids = [...new Set(parsed.filter((v): v is string => typeof v === "string" && v !== ""))];
    return ids.map((identity) => ({
      identity,
      name: null,
      username: null,
      avatarUrl: null,
      blockedAt: null,
    }));
  } catch {
    return [];
  }
}

/* ---------------------------------------------------------------- changes */

type Listener = (people: BlockedPerson[]) => void;
const listeners = new Set<Listener>();

/**
 * Hear about every change, wherever it was made: a room screen and the
 * Settings list can both be mounted, and unblocking in one must reach the
 * other. Returns the unsubscribe function.
 */
export function onBlockedPeopleChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/* ------------------------------------------------------------------ store */

/*
 * Every change is a read-modify-write of the stored list. They're chained
 * so two quick taps (block in a room, unblock in Settings) can't interleave
 * and lose one.
 */
let queue: Promise<unknown> = Promise.resolve();

async function read(): Promise<BlockedPerson[]> {
  try {
    const current = parseBlockedPeople(await AsyncStorage.getItem(KEY));
    if (current) return current;
    const migrated = fromLegacy(await AsyncStorage.getItem(LEGACY_KEY));
    await AsyncStorage.setItem(KEY, JSON.stringify(migrated));
    await AsyncStorage.removeItem(LEGACY_KEY);
    return migrated;
  } catch {
    return [];
  }
}

function update(change: (people: BlockedPerson[]) => BlockedPerson[]): Promise<BlockedPerson[]> {
  const next = queue.then(async () => {
    const people = change(await read());
    try {
      await AsyncStorage.setItem(KEY, JSON.stringify(people));
    } catch {
      // Ignore storage errors: the change still applies for this session.
    }
    listeners.forEach((listener) => listener(people));
    return people;
  });
  queue = next.catch(() => {});
  return next;
}

/** Everyone blocked, most recent first. */
export async function getBlockedPeople(): Promise<BlockedPerson[]> {
  await queue;
  const people = await read();
  return [...people].sort((a, b) => (b.blockedAt ?? "").localeCompare(a.blockedAt ?? ""));
}

export async function getBlockedIdentities(): Promise<Set<string>> {
  return new Set((await getBlockedPeople()).map((p) => p.identity));
}

/** Block someone, remembering who they are now. Blocking again refreshes the details. */
export function blockPerson(person: {
  identity: string;
  name?: string | null;
  username?: string | null;
  avatarUrl?: string | null;
}): Promise<BlockedPerson[]> {
  return update((people) => [
    {
      identity: person.identity,
      name: str(person.name),
      username: str(person.username),
      avatarUrl: str(person.avatarUrl),
      blockedAt: new Date().toISOString(),
    },
    ...people.filter((p) => p.identity !== person.identity),
  ]);
}

export function unblockPerson(identity: string): Promise<BlockedPerson[]> {
  return update((people) => people.filter((p) => p.identity !== identity));
}
