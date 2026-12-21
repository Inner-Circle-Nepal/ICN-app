import type { GetToken } from "./chautari";
import { readerCall } from "./readerProfile";

/**
 * Reader posts and the Following feed (site `/api/reader/posts*`,
 * `/api/reader/feed`, `/api/reader/profile/[username]/posts`).
 * Contract: `docs/contracts/posts.md`. Failures throw `ReaderApiError` with
 * the server's `reason` and message.
 */

export type PostKind = "text" | "story" | "recording";

export interface PostAuthor {
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface PostPhoto {
  url: string;
  width: number;
  height: number;
}

export type PostStory =
  | {
      available: true;
      id: string;
      slug: string;
      title: string;
      titleNe: string | null;
      excerpt: string | null;
      imageUrl: string | null;
      section: string | null;
      publishedAt: string | null;
      url: string;
    }
  | { available: false };

export interface PostView {
  id: string;
  kind: PostKind;
  createdAt: string;
  /** Null only if the author's profile is gone. */
  author: PostAuthor | null;
  body: string | null;
  photos: PostPhoto[];
  story: PostStory | null;
  recording: { title: string | null; durationMs: number | null; recordedAt: string | null } | null;
  /** The viewer wrote it (they may delete it). */
  mine: boolean;
}

/** A live or booked room of someone you follow (first feed page only). */
export interface FeedRoom {
  slug: string;
  title: string;
  status: "live" | "scheduled";
  scheduledFor: string | null;
  startedAt: string | null;
  bannerUrl: string | null;
  inviteOnly: boolean;
  host: PostAuthor | null;
}

export interface FollowSuggestion {
  username: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  followerCount: number;
}

export type FeedPage =
  | { following: 0; suggestions: FollowSuggestion[] }
  | { following: number; rooms: FeedRoom[]; posts: PostView[]; nextCursor: string | null };

export interface PostsPage {
  posts: PostView[];
  nextCursor: string | null;
}

/** What the composer sends: words, photo paths from `uploadPostPhoto`, or a story's id. */
export interface NewPost {
  body?: string;
  photos?: string[];
  articleId?: string;
}

export interface UploadedPhoto {
  path: string;
  url: string;
  width: number;
  height: number;
}

/** A photo upload: the server resizes it; give it time on a slow connection. */
const UPLOAD_TIMEOUT_MS = 60_000;

const withCursor = (path: string, cursor?: string | null) =>
  cursor ? `${path}?cursor=${encodeURIComponent(cursor)}` : path;

/** The Following tab. Signed in only. */
export async function getFeed(getToken: GetToken, cursor?: string | null): Promise<FeedPage> {
  const res = await readerCall<{
    following: number;
    suggestions?: FollowSuggestion[];
    rooms?: FeedRoom[];
    posts?: PostView[];
    nextCursor?: string | null;
  }>(withCursor("/api/reader/feed", cursor), { method: "GET" }, { getToken });
  const page = res!;
  if (!page.following) return { following: 0, suggestions: page.suggestions ?? [] };
  return {
    following: page.following,
    rooms: page.rooms ?? [],
    posts: page.posts ?? [],
    nextCursor: page.nextCursor ?? null,
  };
}

/**
 * A reader's posts, newest first. Public; with `getToken` the viewer's own
 * come back `mine: true`. `null` when there is no such reader (404 `not_found`).
 */
export async function getProfilePosts(
  username: string,
  getToken?: GetToken,
  cursor?: string | null,
): Promise<PostsPage | null> {
  const res = await readerCall<{ posts: PostView[]; nextCursor: string | null }>(
    withCursor(`/api/reader/profile/${encodeURIComponent(username)}/posts`, cursor),
    { method: "GET" },
    { getToken, optionalAuth: true, nullOn: 404, nullReason: "not_found" },
  );
  if (!res) return null;
  return { posts: res.posts ?? [], nextCursor: res.nextCursor ?? null };
}

/** Uploads one photo (base64, with or without a `data:` prefix). */
export async function uploadPostPhoto(getToken: GetToken, base64: string): Promise<UploadedPhoto> {
  const res = await readerCall<UploadedPhoto>(
    "/api/reader/posts/photos",
    { method: "POST", body: JSON.stringify({ image: base64 }) },
    { getToken, timeoutMs: UPLOAD_TIMEOUT_MS },
  );
  return { path: res!.path, url: res!.url, width: res!.width, height: res!.height };
}

export async function createPost(getToken: GetToken, post: NewPost): Promise<PostView> {
  const body: Record<string, unknown> = {};
  if (post.body) body.body = post.body;
  if (post.photos?.length) body.photos = post.photos;
  if (post.articleId) body.articleId = post.articleId;
  const res = await readerCall<{ post: PostView }>(
    "/api/reader/posts",
    { method: "POST", body: JSON.stringify(body) },
    { getToken, timeoutMs: 15_000 },
  );
  return res!.post;
}

export async function deletePost(getToken: GetToken, id: string): Promise<void> {
  await readerCall<{ deleted: string }>(
    `/api/reader/posts/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    { getToken },
  );
}

/** A recording post's audio, signed for 6 h. `null` when it's no longer available. Public. */
export async function getPostAudio(id: string): Promise<string | null> {
  const res = await readerCall<{ audioUrl: string }>(
    `/api/reader/posts/${encodeURIComponent(id)}/audio`,
    { method: "GET" },
    { nullOn: 404, nullReason: "recording_not_found" },
  );
  return res?.audioUrl ?? null;
}
