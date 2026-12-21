import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Posts and the Following feed: the API client (what each answer means) and
 * the composer's rules (counting as the server counts, pasted story links).
 */

vi.mock("@/constants/config", () => ({ SITE_URL: "https://site.test" }));
vi.mock("@/constants/site", () => ({ site: { url: "https://icn.news" } }));

import { ReaderApiError } from "@/lib/api/readerProfile";
import {
  createPost,
  deletePost,
  getFeed,
  getPostAudio,
  getProfilePosts,
  uploadPostPhoto,
  type PostView,
} from "@/lib/api/posts";
import {
  POST_MAX_CHARS,
  charCount,
  charsLeft,
  cleanPostBody,
  postTime,
  roomWhen,
  storyLinkIn,
  withoutLink,
} from "@/features/posts/text";
import { flattenPosts } from "@/features/posts/pages";
import { reportBody } from "@/features/reports/reasons";

const getToken = async () => "token";

const post: PostView = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "text",
  createdAt: "2026-12-21T10:00:00.000Z",
  author: { username: "sita", displayName: "Sita", avatarUrl: null },
  body: "Hello",
  photos: [],
  story: null,
  recording: null,
  mine: false,
};

function reply(status: number, body: unknown) {
  const fn = vi.fn(
    async (_url: string, _init?: RequestInit) =>
      new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
  );
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe("feed client", () => {
  it("following nobody: suggestions", async () => {
    const fetch = reply(200, {
      ok: true,
      following: 0,
      suggestions: [{ username: "ram", displayName: "Ram", bio: null, avatarUrl: null, followerCount: 3 }],
    });
    const page = await getFeed(getToken);
    expect(page).toEqual({
      following: 0,
      suggestions: [{ username: "ram", displayName: "Ram", bio: null, avatarUrl: null, followerCount: 3 }],
    });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://site.test/api/reader/feed");
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer token");
  });

  it("following people: rooms, posts and the next cursor", async () => {
    const fetch = reply(200, { ok: true, following: 2, rooms: [], posts: [post], nextCursor: "abc" });
    const page = await getFeed(getToken, "prev cursor");
    expect(page).toEqual({ following: 2, rooms: [], posts: [post], nextCursor: "abc" });
    expect(fetch.mock.calls[0][0]).toBe("https://site.test/api/reader/feed?cursor=prev%20cursor");
  });
});

describe("posts client", () => {
  it("a profile's posts; null only for the site's not_found", async () => {
    reply(200, { ok: true, posts: [post], nextCursor: null });
    expect(await getProfilePosts("sita")).toEqual({ posts: [post], nextCursor: null });
    reply(404, { ok: false, error: "No such reader.", reason: "not_found" });
    expect(await getProfilePosts("nobody")).toBeNull();
    reply(404, "<html>Not Found</html>");
    await expect(getProfilePosts("sita")).rejects.toBeInstanceOf(ReaderApiError);
  });

  it("asks for your own posts with your session, so they come back mine", async () => {
    const fetch = reply(200, { ok: true, posts: [], nextCursor: null });
    await getProfilePosts("me", getToken);
    expect((fetch.mock.calls[0][1]?.headers as Record<string, string>).authorization).toBe("Bearer token");
  });

  it("uploads a photo and returns its path", async () => {
    const fetch = reply(201, { ok: true, path: "u/x_800x600.jpg", url: "https://media/x", width: 800, height: 600 });
    expect(await uploadPostPhoto(getToken, "data:image/jpeg;base64,AAAA")).toEqual({
      path: "u/x_800x600.jpg",
      url: "https://media/x",
      width: 800,
      height: 600,
    });
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({ image: "data:image/jpeg;base64,AAAA" });
  });

  it("sends only what the post has", async () => {
    const fetch = reply(201, { ok: true, post });
    await createPost(getToken, { body: "Hi", photos: [] });
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({ body: "Hi" });
    await createPost(getToken, { articleId: "a-id" });
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual({ articleId: "a-id" });
  });

  it("passes refusals through with the server's words", async () => {
    reply(422, { ok: false, error: "Posts can be up to 500 characters.", reason: "too_long" });
    await expect(createPost(getToken, { body: "x" })).rejects.toMatchObject({
      reason: "too_long",
      message: "Posts can be up to 500 characters.",
    });
  });

  it("deletes with DELETE", async () => {
    const fetch = reply(200, { ok: true, deleted: post.id });
    await deletePost(getToken, post.id);
    expect(fetch.mock.calls[0][0]).toBe(`https://site.test/api/reader/posts/${post.id}`);
    expect(fetch.mock.calls[0][1]?.method).toBe("DELETE");
  });

  it("a recording post's audio, or null when it's gone", async () => {
    reply(200, { ok: true, audioUrl: "https://storage/a.ogg?sig" });
    expect(await getPostAudio(post.id)).toBe("https://storage/a.ogg?sig");
    reply(404, { ok: false, error: "That recording isn't available.", reason: "recording_not_found" });
    expect(await getPostAudio(post.id)).toBeNull();
  });
});

describe("composer rules", () => {
  it("tidies like the server and counts code points", () => {
    expect(cleanPostBody("  a  \r\n\r\n\r\n b \u200B ")).toBe("a\n\nb");
    expect(charCount("नमस्ते")).toBe(6);
    expect(charCount("👍")).toBe(1);
    expect(charsLeft("x".repeat(POST_MAX_CHARS + 2))).toBe(-2);
    expect(charsLeft("   hi   ")).toBe(POST_MAX_CHARS - 2);
  });

  it("finds a story link, not a section or another site", () => {
    expect(storyLinkIn("look https://icn.news/politics/budget-2026, wow")).toEqual({
      url: "https://icn.news/politics/budget-2026",
      slug: "budget-2026",
    });
    expect(storyLinkIn("https://icn.news/politics")).toBeNull();
    expect(storyLinkIn("https://example.com/politics/budget")).toBeNull();
    expect(storyLinkIn("https://icn.news/chautari/some-room")).toBeNull();
    expect(withoutLink("Read this https://icn.news/politics/budget-2026 now", "https://icn.news/politics/budget-2026")).toBe(
      "Read this now",
    );
  });

  it("short times", () => {
    const now = Date.parse("2026-12-21T12:00:00Z");
    expect(postTime("2026-12-21T11:59:30Z", now)).toBe("now");
    expect(postTime("2026-12-21T11:55:00Z", now)).toBe("5m");
    expect(postTime("2026-12-21T09:00:00Z", now)).toBe("3h");
    expect(postTime("2026-12-19T12:00:00Z", now)).toBe("2d");
    expect(postTime("2026-12-01T12:00:00Z", now)).toMatch(/1 Dec/);
    expect(postTime("2025-12-01T12:00:00Z", now)).toMatch(/2025/);
  });

  it("rooms say live now, or when", () => {
    expect(roomWhen({ status: "live", scheduledFor: null })).toBe("Live now");
    expect(roomWhen({ status: "scheduled", scheduledFor: "2026-12-22T13:45:00Z" })).toMatch(/NPT$/);
  });

  it("pages are joined without repeats", () => {
    const other = { ...post, id: "2" };
    expect(flattenPosts([{ posts: [post] }, null, { posts: [post, other] }]).map((p) => p.id)).toEqual([post.id, "2"]);
  });

  it("reports a post by its id", () => {
    expect(reportBody({ kind: "post", postId: "p1" }, "spam", " junk ")).toEqual({
      reason: "spam",
      details: "junk",
      postId: "p1",
    });
  });
});
