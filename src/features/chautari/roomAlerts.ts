/**
 * Alerts from a Chautari room the reader is in (the user, 2026-12-22):
 *
 * - **Raised hands** go to the host and moderators who turned on the bell in
 *   the room's top bar, as a notification while the app is in the
 *   background (opt-in, the user: hosts won't want all the sounds). In the
 *   app the room already shows them. The bell is remembered on the phone for
 *   every room the reader runs (the user, 2026-12-22; `handAlertsSetting.ts`).
 * - **@mentions** in the chat go to the person named: a notification in the
 *   background, a toast in the app, nothing while that room's chat is open.
 *
 * Both are made on the phone from what the room already receives (LiveKit
 * participant attributes and chat packets); nothing is sent by the server.
 * The rules here are pure, so they're tested without React Native.
 */

import type { ChatMessage } from "./chat";

/** The part of a room member these rules read. */
export interface AlertMember {
  identity: string;
  name: string;
  isLocal: boolean;
  handRaised: boolean;
  isModerator: boolean;
}

/** Whether the reader holds the room's controls, so hands are theirs to answer. */
export function runsRoom(role: string | null, members: readonly AlertMember[]): boolean {
  if (role === "host" || role === "moderator") return true;
  return members.some((m) => m.isLocal && m.isModerator);
}

/** Everyone else with a hand up, by identity. */
export function raisedHands(members: readonly AlertMember[]): Set<string> {
  return new Set(members.filter((m) => !m.isLocal && m.handRaised).map((m) => m.identity));
}

/** The members whose hands went up since `before`. */
export function handsRaisedSince(
  before: ReadonlySet<string>,
  members: readonly AlertMember[],
): AlertMember[] {
  return members.filter((m) => !m.isLocal && m.handRaised && !before.has(m.identity));
}

/**
 * The notification's line: the newest hand, and how many others are waiting.
 * `waiting` counts every hand up now, the newest included.
 */
export function handAlertBody(newest: string, waiting: number): string {
  const others = waiting - 1;
  if (others <= 0) return `${newest} raised a hand`;
  return `${newest} and ${others} ${others === 1 ? "other" : "others"} want to speak`;
}

const USERNAME_CHAR = /[a-z0-9_]/i;

/**
 * Whether `text` names `@username`, as a whole handle: `@ram` is a mention of
 * ram, `@ramesh` and `email@ram.com` are not. Case doesn't matter; usernames
 * are lower case (`^[a-z0-9_]{3,30}$`).
 */
export function mentions(text: string, username: string | null | undefined): boolean {
  if (!username) return false;
  const lower = text.toLowerCase();
  const handle = `@${username.toLowerCase()}`;
  let at = lower.indexOf(handle);
  while (at !== -1) {
    const before = at === 0 ? "" : lower[at - 1];
    const after = lower[at + handle.length] ?? "";
    if (!USERNAME_CHAR.test(before) && !USERNAME_CHAR.test(after)) return true;
    at = lower.indexOf(handle, at + 1);
  }
  return false;
}

/**
 * A message cut around the reader's own `@username`, so it can be shown in a
 * highlight (the user, 2026-12-22: only for the person tagged; everyone else
 * sees the message plain). Same whole-handle rule as `mentions`; the text is
 * kept exactly as written.
 */
export function mentionParts(
  text: string,
  username: string | null | undefined,
): { text: string; me: boolean }[] {
  if (!username || !mentions(text, username)) return [{ text, me: false }];
  const lower = text.toLowerCase();
  const handle = `@${username.toLowerCase()}`;
  const parts: { text: string; me: boolean }[] = [];
  let from = 0;
  let at = lower.indexOf(handle);
  while (at !== -1) {
    const before = at === 0 ? "" : lower[at - 1];
    const after = lower[at + handle.length] ?? "";
    if (!USERNAME_CHAR.test(before) && !USERNAME_CHAR.test(after)) {
      if (at > from) parts.push({ text: text.slice(from, at), me: false });
      parts.push({ text: text.slice(at, at + handle.length), me: true });
      from = at + handle.length;
    }
    at = lower.indexOf(handle, at + 1);
  }
  if (from < text.length) parts.push({ text: text.slice(from), me: false });
  return parts;
}

/**
 * A live chat message that should alert the reader: it names them, isn't
 * their own, isn't a gift card, and isn't from someone they blocked.
 */
export function isMentionOf(
  message: ChatMessage,
  me: { identity: string | null | undefined; username: string | null | undefined },
  blocked: ReadonlySet<string>,
): boolean {
  if (message.gift) return false;
  if (me.identity && message.authorId === me.identity) return false;
  if (blocked.has(message.authorId)) return false;
  return mentions(message.text, me.username);
}

/** A mention's notification line: the message, shortened for the shade. */
export function mentionBody(text: string, max = 140): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/*
 * Which room's chat the reader has open, if any. Set by the room screen,
 * read when a mention arrives: no toast for a message they're looking at.
 */
let chatInView: string | null = null;

export function setChatInView(slug: string | null): void {
  chatInView = slug;
}

export function isChatInView(slug: string): boolean {
  return chatInView === slug;
}

/*
 * The bell: whether this reader wants raised-hand notifications, in every
 * room they run. A tiny store, because the room screen shows it and
 * `useRoomAlerts` (which outlives the screen) reads it; saved on the phone
 * by `handAlertsSetting.ts`.
 */
let handAlerts = false;
const handAlertListeners = new Set<() => void>();

export function setHandAlerts(on: boolean): void {
  if (on === handAlerts) return;
  handAlerts = on;
  handAlertListeners.forEach((l) => l());
}

export function handAlertsOn(): boolean {
  return handAlerts;
}

export function onHandAlertsChange(listener: () => void): () => void {
  handAlertListeners.add(listener);
  return () => {
    handAlertListeners.delete(listener);
  };
}
