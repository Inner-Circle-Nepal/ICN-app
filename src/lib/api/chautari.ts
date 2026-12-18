import { CHAUTARI_API_URL } from "@/constants/config";
import type { ChatMessage } from "@/features/chautari/chat";
import { isClerkOffline } from "@/lib/auth/offline";

/**
 * Talking to the Chautari endpoints on the website.
 *
 * Every call that is not discovery carries a Clerk session token in an
 * `Authorization` header, which the server verifies before it will do
 * anything. The app holds no LiveKit credential and no Supabase service key:
 * it asks for a short-lived join token and is told what it may do.
 *
 * `getToken` is passed in rather than imported so this module stays free of
 * React — the caller gets it from Clerk's `useAuth()` and hands it over.
 */

export type RoomRole = "host" | "moderator" | "speaker" | "listener";
export type RoomStatus = "scheduled" | "live" | "ended";

export interface DiscoverRoom {
  slug: string;
  title: string;
  description: string | null;
  hostName: string | null;
  status: "scheduled" | "live";
  startedAt: string | null;
  scheduledFor: string | null;
  listeners: number;
  speakers: number;
  isFull: boolean;
  /** Cover photo, 16:9. Null for rooms without one (and older servers). */
  bannerUrl?: string | null;
  hostUsername?: string | null;
  hostAvatarUrl?: string | null;
  /** Listed, but joining means an invite or asking (older servers: absent). */
  inviteOnly?: boolean;
  /** Being recorded right now (servers with recordings; absent before). */
  recording?: boolean;
}

/** A person shown on a room's details: its host or a moderator. */
export interface RoomPerson {
  name: string;
  username: string | null;
  avatarUrl: string | null;
}

/** One room's public details, for the waiting room before it goes live. */
export interface RoomDetails {
  slug: string;
  title: string;
  description: string | null;
  status: RoomStatus;
  scheduledFor: string | null;
  startedAt: string | null;
  bannerUrl: string | null;
  /** Joining needs an invite, or the host letting you in. */
  inviteOnly?: boolean;
  /** Anyone in the room may invite their own followers. */
  membersCanInvite?: boolean;
  /** Being recorded right now (servers with recordings; absent before). */
  recording?: boolean;
  host: RoomPerson;
  moderators: RoomPerson[];
}

/** A room the reader hosts or moderates, on the "Your rooms" page. */
export interface MyRoom {
  slug: string;
  title: string;
  status: "scheduled" | "live";
  scheduledFor: string | null;
  startedAt: string | null;
  bannerUrl: string | null;
  inviteOnly?: boolean;
  role: "host" | "moderator";
}

export interface JoinGrant {
  token: string;
  url: string;
  identity: string;
  role: RoomRole;
  canPublish: boolean;
  expiresInSeconds: number;
  room: {
    slug: string;
    title: string;
    status: RoomStatus;
    /** The room is being recorded as you join. */
    recording?: boolean;
    /** You already agreed to be recorded in this room (asked once per room). */
    recordingConsent?: boolean;
  };
}

/** A failure the UI can explain without guessing. */
export class ChautariError extends Error {
  readonly reason: string;
  readonly status: number;
  constructor(reason: string, message: string, status = 0) {
    super(message);
    this.name = "ChautariError";
    this.reason = reason;
    this.status = status;
  }
}

export type GetToken = () => Promise<string | null>;

/**
 * Per-request timeout for Chautari API calls.
 *
 * The upstream used to be 20s. In practice a healthy server responds in well
 * under a second; a 20s wait is only ever hit when the backend is unreachable.
 * During an outage that long wait, multiplied by React Query's default three
 * retries, left readers staring at a spinner for close to a minute before the
 * error state rendered. Six seconds is short enough to fail fast to a clear
 * "offline" message and long enough to tolerate a slow handset on 3G.
 */
const CHAUTARI_FETCH_TIMEOUT_MS = 6_000;

async function call<T>(
  path: string,
  init: RequestInit,
  getToken?: GetToken,
  /** A photo upload over a mobile connection needs longer than a JSON call. */
  timeoutMs: number = CHAUTARI_FETCH_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let headers: Record<string, string> = {
    "content-type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  if (getToken) {
    let token: string | null;
    try {
      token = await getToken();
    } catch (e) {
      clearTimeout(timer);
      if (isClerkOffline(e)) {
        throw new ChautariError("offline", "Could not reach the newsroom. Check your connection.");
      }
      throw e;
    }
    if (!token) {
      clearTimeout(timer);
      throw new ChautariError("not_signed_in", "Sign in to continue.", 401);
    }
    headers = { ...headers, authorization: `Bearer ${token}` };
  }

  let response: Response;
  try {
    response = await fetch(`${CHAUTARI_API_URL}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
  } catch (e) {
    throw new ChautariError(
      (e as Error).name === "AbortError" ? "timeout" : "offline",
      (e as Error).name === "AbortError"
        ? "That took too long. Please try again."
        : "Could not reach the newsroom. Check your connection.",
    );
  } finally {
    clearTimeout(timer);
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    throw new ChautariError("invalid_response", "Something went wrong.", response.status);
  }

  if (!response.ok || payload.ok !== true) {
    throw new ChautariError(
      typeof payload.reason === "string" ? payload.reason : "server_error",
      typeof payload.error === "string" ? payload.error : "Something went wrong.",
      response.status,
    );
  }

  return payload as T;
}

/** Public: no sign-in needed to see what is on air. */
export async function discoverRooms(): Promise<DiscoverRoom[]> {
  const res = await call<{ rooms: DiscoverRoom[] }>("/api/chautari/discover", {
    method: "GET",
  });
  return res.rooms ?? [];
}

export async function openRoom(
  getToken: GetToken,
  args: {
    title: string;
    description?: string;
    hostName?: string | null;
    /** ISO time to book the room for; omitted opens it now. */
    scheduledFor?: string | null;
    /** A URL returned by `uploadBanner`. */
    bannerUrl?: string | null;
    /** Up to three @handles to make moderators from the start. */
    moderators?: string[];
    /** Only invited people, or people the host lets in, can join. */
    inviteOnly?: boolean;
  },
): Promise<{ slug: string; title: string; status: RoomStatus }> {
  const res = await call<{ room: { slug: string; title: string; status: RoomStatus } }>(
    "/api/chautari/rooms",
    { method: "POST", body: JSON.stringify(args) },
    getToken,
  );
  return res.room;
}

/**
 * Upload a cover photo for a room about to be created. The server resizes it
 * and returns the URL to pass to `openRoom`.
 */
export async function uploadBanner(getToken: GetToken, base64: string): Promise<string> {
  const res = await call<{ url: string }>(
    "/api/chautari/banner",
    { method: "POST", body: JSON.stringify({ image: base64 }) },
    getToken,
    60_000,
  );
  return res.url;
}

/** Go live: start a booked room. Host or an assigned moderator only. */
export async function startRoom(getToken: GetToken, slug: string): Promise<void> {
  await call("/api/chautari/rooms/start", { method: "POST", body: JSON.stringify({ slug }) }, getToken);
}

/**
 * A room's public details. Pass `getToken` when signed in to also learn
 * whether this reader may start it.
 */
export async function getRoomDetails(
  slug: string,
  getToken?: GetToken,
): Promise<{ room: RoomDetails; canStart: boolean }> {
  return call<{ room: RoomDetails; canStart: boolean }>(
    `/api/chautari/rooms/${encodeURIComponent(slug)}`,
    { method: "GET" },
    getToken,
  );
}

export type InviteResult = {
  /** Newly invited: they get a notification. */
  invited: string[];
  /** Invited to this room before; nothing sent again. */
  alreadyInvited: string[];
  /** Not reached: they don't follow you with alerts on (or no such reader). */
  notReachable: string[];
};

/**
 * Invite readers to a room by @handle. Host or an assigned moderator only;
 * reaches only people who follow the caller with Chautari alerts on.
 */
export async function inviteToRoom(
  getToken: GetToken,
  slug: string,
  usernames: string[],
): Promise<InviteResult> {
  const res = await call<Partial<InviteResult>>(
    "/api/chautari/invite",
    { method: "POST", body: JSON.stringify({ slug, usernames }) },
    getToken,
  );
  return {
    invited: res.invited ?? [],
    alreadyInvited: res.alreadyInvited ?? [],
    notReachable: res.notReachable ?? [],
  };
}

/* ------------------------------------------------- invite-only rooms */

export interface RoomSettings {
  inviteOnly: boolean;
  membersCanInvite: boolean;
}

/** Host or moderator: lock or unlock the room, or let members invite. */
export async function updateRoomSettings(
  getToken: GetToken,
  slug: string,
  changes: Partial<RoomSettings>,
): Promise<RoomSettings> {
  const res = await call<RoomSettings>(
    "/api/chautari/rooms/settings",
    { method: "POST", body: JSON.stringify({ slug, ...changes }) },
    getToken,
  );
  return { inviteOnly: res.inviteOnly, membersCanInvite: res.membersCanInvite };
}

/**
 * Where someone stands with an invite-only room. "admitted": they can join
 * now (invited, let in, or the room was unlocked).
 */
export type JoinRequestState = "none" | "pending" | "approved" | "declined" | "admitted";

/** Ask the host to be let in. Refusals: `asked_recently`, `room_ended`, … */
export async function askToJoin(getToken: GetToken, slug: string): Promise<JoinRequestState> {
  const res = await call<{ status: JoinRequestState }>(
    "/api/chautari/join-request",
    { method: "POST", body: JSON.stringify({ slug }) },
    getToken,
  );
  return res.status;
}

export async function getJoinRequestState(getToken: GetToken, slug: string): Promise<JoinRequestState> {
  const res = await call<{ status: JoinRequestState }>(
    `/api/chautari/join-request?slug=${encodeURIComponent(slug)}`,
    { method: "GET" },
    getToken,
  );
  return res.status;
}

/** Someone asking to join, as the host and moderators see them. */
export interface JoinRequest {
  requestId: string;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  askedAt: string;
}

export async function getJoinRequests(getToken: GetToken, slug: string): Promise<JoinRequest[]> {
  const res = await call<{ requests: JoinRequest[] }>(
    `/api/chautari/rooms/${encodeURIComponent(slug)}/requests`,
    { method: "GET" },
    getToken,
  );
  return res.requests ?? [];
}

/** Let someone in, or not. Returns who is still waiting. */
export async function decideJoinRequest(
  getToken: GetToken,
  slug: string,
  requestId: string,
  approve: boolean,
): Promise<JoinRequest[]> {
  const res = await call<{ requests: JoinRequest[] }>(
    `/api/chautari/rooms/${encodeURIComponent(slug)}/requests`,
    { method: "POST", body: JSON.stringify({ requestId, approve }) },
    getToken,
  );
  return res.requests ?? [];
}

/** Rooms the reader hosts or moderates, live or booked. */
export async function getMyRooms(getToken: GetToken): Promise<MyRoom[]> {
  const res = await call<{ rooms: MyRoom[] }>("/api/chautari/rooms/mine", { method: "GET" }, getToken);
  return res.rooms ?? [];
}

export async function endRoom(getToken: GetToken, slug: string): Promise<void> {
  await call(
    `/api/chautari/rooms?slug=${encodeURIComponent(slug)}`,
    { method: "DELETE" },
    getToken,
  );
}

/**
 * Ask for permission to join.
 *
 * The returned token expires in minutes, so this is called again on
 * reconnect rather than kept for the length of the broadcast.
 */
export async function requestJoin(
  getToken: GetToken,
  args: { roomSlug: string; displayName?: string | null },
  /** Device context for the listening log (features/chautari/joinContext.ts). */
  contextHeaders: Record<string, string> = {},
): Promise<JoinGrant> {
  return call<JoinGrant>(
    "/api/chautari/token",
    { method: "POST", body: JSON.stringify(args), headers: contextHeaders },
    getToken,
  );
}

/**
 * Raise or lower a hand. `visible` is whether the room was told: when true,
 * the hand arrives as a participant attribute; an older server omits it.
 *
 * Raising one in a room being recorded needs the reader's yes to being
 * recorded, once per room: without it the server refuses with
 * `recording_consent_required`. Send `recordingConsent` only once they agree.
 */
export async function setHandRaised(
  getToken: GetToken,
  args: { roomSlug: string; raised: boolean; displayName?: string | null; recordingConsent?: true },
): Promise<{ visible: boolean }> {
  const res = await call<{ visible?: boolean }>(
    "/api/chautari/hand",
    { method: "POST", body: JSON.stringify(args) },
    getToken,
  );
  return { visible: res.visible === true };
}

/**
 * Answer "this room is being recorded: stay on stage?". Yes is kept for the
 * room's life; no moves someone on stage back to listening (a moderator loses
 * the role). The host is never asked.
 */
export async function setRecordingConsent(
  getToken: GetToken,
  roomSlug: string,
  consent: boolean,
): Promise<void> {
  await call<{ consent: boolean }>(
    "/api/chautari/recording-consent",
    { method: "POST", body: JSON.stringify({ roomSlug, consent }) },
    getToken,
  );
}

export type ModerationAction =
  | "approve_speaker"
  | "deny_speaker"
  | "demote_speaker"
  | "mute"
  | "remove"
  | "make_moderator"
  | "remove_moderator";

export async function moderate(
  getToken: GetToken,
  args: { roomSlug: string; targetUserId: string; action: ModerationAction },
): Promise<{ role: RoomRole; applied: boolean }> {
  return call<{ role: RoomRole; applied: boolean }>(
    "/api/chautari/moderate",
    { method: "POST", body: JSON.stringify(args) },
    getToken,
  );
}

/* -------------------------------------------------------------- live chat */

/**
 * The most recent chat messages in a room, oldest first. Needs a sign-in,
 * like joining: messages carry their authors' account ids.
 */
export async function getChat(
  getToken: GetToken,
  slug: string,
): Promise<{ messages: ChatMessage[]; open: boolean }> {
  const res = await call<{ messages: ChatMessage[]; open?: boolean }>(
    `/api/chautari/chat?roomSlug=${encodeURIComponent(slug)}`,
    { method: "GET" },
    getToken,
  );
  return { messages: res.messages ?? [], open: res.open !== false };
}

/**
 * Send a message. The server checks the reader is in the room, stores it and
 * pushes it to everyone; the stored message comes back so the sender sees it
 * at once even if the broadcast is slow. Refusals carry a `reason`:
 * `not_in_room`, `removed_from_room`, `room_ended`, `empty`, `too_long`.
 */
export async function sendChat(
  getToken: GetToken,
  slug: string,
  text: string,
): Promise<ChatMessage> {
  const res = await call<{ message: ChatMessage }>(
    "/api/chautari/chat",
    { method: "POST", body: JSON.stringify({ roomSlug: slug, text }) },
    getToken,
  );
  return res.message;
}

/** Remove a message: the host, a moderator, or whoever wrote it. */
export async function deleteChat(getToken: GetToken, slug: string, messageId: string): Promise<void> {
  await call(
    "/api/chautari/chat",
    { method: "DELETE", body: JSON.stringify({ roomSlug: slug, messageId }) },
    getToken,
  );
}

/* --------------------------------------------------------- sound effects */

/**
 * Play applause for the whole room. Host or moderator only; the server
 * refuses anyone else with `not_host`, and rate limits rounds (429).
 */
export async function playRoomEffect(getToken: GetToken, slug: string, effect: "clap"): Promise<void> {
  await call(
    "/api/chautari/effect",
    { method: "POST", body: JSON.stringify({ roomSlug: slug, effect }) },
    getToken,
  );
}

/* ------------------------------------------------------------------ gifts */

export interface GiftSent {
  giftId: string;
  coins: number;
  /** The sender's coins after the gift. */
  balance: number;
  /** True when this `requestId` had already been sent: nothing moved twice. */
  replay: boolean;
  /** Whether the room was told; the gift stands either way. */
  delivered: boolean;
}

/**
 * Send the host a gift. `requestId` is a fresh UUID per tap and is reused
 * when retrying that same tap, so a retry never spends twice. Refusals arrive
 * as `ChautariError` reasons: `insufficient_coins` (402), `gifts_disabled`,
 * `not_in_room`, `cannot_gift_self`, `room_ended`, `gift_unavailable`.
 */
export async function sendGift(
  getToken: GetToken,
  args: { roomSlug: string; giftId: string; requestId: string },
): Promise<GiftSent> {
  return call<GiftSent>(
    "/api/chautari/gift",
    { method: "POST", body: JSON.stringify(args) },
    getToken,
  );
}

export interface GiftPerson {
  name: string;
  username: string | null;
  avatarUrl: string | null;
}

export interface RoomSupporters {
  /** Everyone who gifted, names only, in the order they first gave. */
  supporters: GiftPerson[];
  /** Only for the room's host: amounts, to thank people by name. */
  host: {
    totalCoins: number;
    timeline: (GiftPerson & { id: string; giftId: string; giftName: string; coins: number; sentAt: string })[];
    totals: (GiftPerson & { coins: number })[];
  } | null;
}

/** A room's supporters; the host's copy also carries the amounts. */
export async function getRoomSupporters(getToken: GetToken, slug: string): Promise<RoomSupporters> {
  const res = await call<RoomSupporters & { ok: true }>(
    `/api/chautari/rooms/${encodeURIComponent(slug)}/gifts`,
    { method: "GET" },
    getToken,
  );
  return { supporters: res.supporters, host: res.host };
}

/**
 * React with an emoji (a quick run of taps grouped as `count`). Answers how
 * many the server accepted; over the allowance it refuses with `slow_down`,
 * which callers ignore.
 */
export async function sendReaction(
  getToken: GetToken,
  slug: string,
  reaction: string,
  count: number,
): Promise<number> {
  const res = await call<{ accepted: number }>(
    "/api/chautari/react",
    { method: "POST", body: JSON.stringify({ roomSlug: slug, reaction, count }) },
    getToken,
  );
  return res.accepted ?? count;
}

/**
 * Start or stop recording a live room: the host or a moderator in it. The
 * server answers whether it is now recording; every app in the room hears it
 * as a `recording` room event. Refusals: `already_recording`, `not_recording`,
 * `recording_busy` (the server is at its limit), `recording_unavailable`,
 * `not_host`, `room_ended`; each with a message to show.
 */
export async function setRecording(
  getToken: GetToken,
  slug: string,
  action: "start" | "stop",
): Promise<{ recording: boolean }> {
  const res = await call<{ recording: boolean }>(
    "/api/chautari/recording",
    { method: "POST", body: JSON.stringify({ roomSlug: slug, action }) },
    getToken,
    // Starting asks LiveKit to start the recorder, which can take a moment.
    15_000,
  );
  return { recording: res.recording === true };
}
