import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Followers and following lists: the client (private lists, paging) and the
 * helpers that keep rows in step after Follow back / Unfollow.
 */

vi.mock("@/constants/config", () => ({ SITE_URL: "https://site.test" }));

import { ReaderApiError, getFollowList, type FollowPerson } from "@/lib/api/readerProfile";
import { countLabel, flattenPeople, withFollowing } from "@/features/profile/followList";

const getToken = async () => "token";
const sita: FollowPerson = {
  username: "sita",
  display_name: "Sita",
  avatar_url: null,
  followed_at: "2026-12-20T10:00:00Z",
  is_following: false,
};

function reply(status: number, body: unknown) {
  const fn = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe("follow lists client", () => {
  it("asks for one list with the session, and pages with the cursor", async () => {
    const fetch = reply(200, { ok: true, people: [sita], nextCursor: "c2" });
    expect(await getFollowList(getToken, "me", "followers")).toEqual({ people: [sita], nextCursor: "c2" });
    expect(fetch.mock.calls[0][0]).toBe("https://site.test/api/reader/profile/me/followers");
    expect((fetch.mock.calls[0][1]?.headers as Record<string, string>).authorization).toBe("Bearer token");

    const next = reply(200, { ok: true, people: [], nextCursor: null });
    await getFollowList(getToken, "me", "following", "c 2");
    expect(next.mock.calls[0][0]).toBe("https://site.test/api/reader/profile/me/following?cursor=c%202");
  });

  it("someone else's list is refused with lists_private", async () => {
    reply(403, { ok: false, error: "Only they can see who they follow and who follows them.", reason: "lists_private" });
    const err = await getFollowList(getToken, "sita", "followers").catch((e) => e);
    expect(err).toBeInstanceOf(ReaderApiError);
    expect(err).toMatchObject({ reason: "lists_private", status: 403 });
  });
});

describe("follow list helpers", () => {
  it("joins pages without repeats", () => {
    const ram = { ...sita, username: "ram" };
    expect(flattenPeople([{ people: [sita], nextCursor: "x" }, { people: [sita, ram], nextCursor: null }]).map((p) => p.username)).toEqual([
      "sita",
      "ram",
    ]);
  });

  it("changes one person's follow state in every page", () => {
    const data = { pages: [{ people: [sita], nextCursor: null }], pageParams: [null] };
    const changed = withFollowing(data, "SITA", true);
    expect(changed?.pages[0].people[0].is_following).toBe(true);
    expect(changed?.pageParams).toEqual([null]);
    expect(withFollowing(undefined, "sita", true)).toBeUndefined();
  });

  it("labels", () => {
    expect(countLabel(1, "followers")).toBe("1 follower");
    expect(countLabel(3, "followers")).toBe("3 followers");
    expect(countLabel(1, "following")).toBe("1 following");
  });
});
