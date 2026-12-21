import { formatBooking } from "@/features/chautari/schedule";
import { resolveDeepLink } from "@/utils/deepLinks";

/**
 * The composer's rules, pure so they are tested without React Native.
 * They mirror the site's `src/lib/reader/posts.ts`, which decides: these
 * only keep the button and the counter honest.
 */

export const POST_MAX_CHARS = 500;
export const POST_MAX_PHOTOS = 4;

/** What the server stores: tidy spaces and line breaks, no invisible characters. */
export function cleanPostBody(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Characters as Postgres counts them (code points, so an emoji is one or two, never more). */
export const charCount = (text: string): number => [...text].length;

/** How many are left once tidied; negative when over. */
export function charsLeft(text: string): number {
  return POST_MAX_CHARS - charCount(cleanPostBody(text));
}

const LINK = /https?:\/\/(?:www\.)?icn\.news\/[^\s<>"')\]]+/gi;

/**
 * The first icn.news story link in the words, if any: pasting one turns the
 * post into a shared story. Section and other pages don't count.
 */
export function storyLinkIn(text: string): { url: string; slug: string } | null {
  for (const match of text.matchAll(LINK)) {
    const url = match[0].replace(/[.,;:!?]+$/, "");
    const target = resolveDeepLink(url);
    if (target?.type === "article") return { url, slug: target.slug };
  }
  return null;
}

/** The words without the story link (the card shows it). */
export function withoutLink(text: string, url: string): string {
  return cleanPostBody(text.split(url).join(" "));
}

/** "now", "5m", "3h", "2d", then "18 Dec" (and the year when it isn't this one). */
export function postTime(iso: string, now: number): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.floor((now - t) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)}d`;
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString("en-GB", sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}

/** "Live now", or when it's booked for (Kathmandu time, as everywhere in Chautari). */
export function roomWhen(room: { status: "live" | "scheduled"; scheduledFor: string | null }): string {
  if (room.status === "live") return "Live now";
  return room.scheduledFor ? formatBooking(room.scheduledFor) : "Booked";
}
