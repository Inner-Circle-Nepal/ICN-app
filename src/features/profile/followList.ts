import type { FollowListPage, FollowPerson } from "@/lib/api/readerProfile";

/**
 * Pure helpers for the followers and following lists (tested without React
 * Native); the hooks are in `useFollowList.ts`.
 */

/** The people across the loaded pages, without repeats. */
export function flattenPeople(pages: FollowListPage[] | undefined): FollowPerson[] {
  const seen = new Set<string>();
  const out: FollowPerson[] = [];
  for (const page of pages ?? []) {
    for (const p of page.people) {
      if (seen.has(p.username)) continue;
      seen.add(p.username);
      out.push(p);
    }
  }
  return out;
}

/** A page list with one person's "you follow them" changed. */
export function withFollowing<T extends { pages: FollowListPage[] }>(
  data: T | undefined,
  username: string,
  following: boolean,
): T | undefined {
  if (!data) return data;
  const name = username.toLowerCase();
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      people: page.people.map((p) => (p.username.toLowerCase() === name ? { ...p, is_following: following } : p)),
    })),
  };
}

/** "1 follower", "12 following". */
export function countLabel(n: number, list: "followers" | "following"): string {
  if (list === "following") return `${n} following`;
  return n === 1 ? "1 follower" : `${n} followers`;
}
