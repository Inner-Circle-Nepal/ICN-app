/**
 * The people picker in the room's chat box (the user, 2026-12-22): typing
 * `@` offers the people in the room, and picking one writes their
 * `@username`, which is what alerts them (`roomAlerts.ts`). Pure, so tested
 * without React Native.
 */

/** The part of a room member the picker reads. */
export interface PickerMember {
  identity: string;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  isLocal: boolean;
}

/** How many people the picker shows at once. */
export const PICKER_LIMIT = 5;

/**
 * The `@word` being typed at the cursor: where its `@` is and what follows
 * it. `null` when the cursor isn't in one (`@` must start the text or follow
 * a space, so `news@ram` isn't one).
 */
export function mentionQuery(text: string, cursor: number): { start: number; query: string } | null {
  const before = text.slice(0, Math.max(0, Math.min(cursor, text.length)));
  const match = /(^|\s)@([a-z0-9_]{0,30})$/i.exec(before);
  if (!match) return null;
  const query = match[2];
  return { start: before.length - query.length - 1, query: query.toLowerCase() };
}

/**
 * The people to offer for `query`: everyone in the room with a username
 * except the reader, those whose username or name starts with it first,
 * then those that only contain it; alphabetical within each.
 */
export function mentionCandidates(
  members: readonly PickerMember[],
  query: string,
  limit = PICKER_LIMIT,
): PickerMember[] {
  const q = query.toLowerCase();
  const seen = new Set<string>();
  const scored: { m: PickerMember; rank: number }[] = [];
  for (const m of members) {
    if (m.isLocal || !m.username || seen.has(m.username)) continue;
    seen.add(m.username);
    const username = m.username.toLowerCase();
    const words = m.name.toLowerCase().split(/\s+/);
    let rank: number;
    if (!q || username.startsWith(q) || words.some((w) => w.startsWith(q))) rank = 0;
    else if (username.includes(q) || m.name.toLowerCase().includes(q)) rank = 1;
    else continue;
    scored.push({ m, rank });
  }
  return scored
    .sort((a, b) => a.rank - b.rank || a.m.name.localeCompare(b.m.name))
    .slice(0, limit)
    .map((s) => s.m);
}

/**
 * Put `@username ` in place of the `@word` from `start` to `cursor`, and say
 * where the cursor goes (after the space).
 */
export function insertMention(
  text: string,
  start: number,
  cursor: number,
  username: string,
): { text: string; cursor: number } {
  const head = text.slice(0, start);
  const tail = text.slice(cursor).replace(/^\S*/, "").replace(/^ /, "");
  const handle = `@${username} `;
  return { text: `${head}${handle}${tail}`, cursor: head.length + handle.length };
}
