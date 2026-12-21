import type { MyRecording } from "@/lib/api/readerProfile";

/**
 * Words for "Your recordings": pure, so they are tested without React Native.
 */

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** "1:05:09", "42:07", "0:31". Seconds are floored; negative or missing is "0:00". */
export function clockTime(seconds: number | null | undefined): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? (seconds as number) : 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** "1 h 5 min", "42 min", "under a minute"; null when the length isn't known yet. */
export function lengthLabel(durationMs: number | null | undefined): string | null {
  if (durationMs == null || !Number.isFinite(durationMs) || durationMs < 0) return null;
  const minutes = Math.floor(durationMs / 60_000);
  if (minutes < 1) return "under a minute";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** "18 Dec 2026", in the phone's time zone. */
export function recordedOn(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/**
 * How long until an unshared recording is deleted: "in 9 days", "tomorrow"
 * (under 48 h but over 24 h), "in 5 hours", "within the hour". Null when it
 * won't be deleted. Rounds down, so it never promises more time than there is.
 */
export function expiryLabel(expiresAt: string | null, now: number): string | null {
  if (!expiresAt) return null;
  const at = new Date(expiresAt).getTime();
  if (Number.isNaN(at)) return null;
  const left = at - now;
  if (left < HOUR_MS) return "within the hour";
  if (left < DAY_MS) {
    const h = Math.floor(left / HOUR_MS);
    return h === 1 ? "in 1 hour" : `in ${h} hours`;
  }
  const days = Math.floor(left / DAY_MS);
  return days === 1 ? "tomorrow" : `in ${days} days`;
}

/** Two days or less left: worth a red mark (the site's pushes go out at 2 days and 1 day). */
export function expiresSoon(expiresAt: string | null, now: number): boolean {
  if (!expiresAt) return false;
  const at = new Date(expiresAt).getTime();
  return !Number.isNaN(at) && at - now <= 2 * DAY_MS;
}

/** Still being made: Egress hasn't finished the file. */
export function isSaving(rec: Pick<MyRecording, "status" | "deleted">): boolean {
  return !rec.deleted && (rec.status === "starting" || rec.status === "active" || rec.status === "stopping");
}

/** Who can hear it, in a few words. */
export function audienceLabel(rec: Pick<MyRecording, "shareUrl" | "publishedAt">): string {
  if (rec.publishedAt && rec.shareUrl) return "Your followers and anyone with the link";
  if (rec.publishedAt) return "Your followers";
  if (rec.shareUrl) return "Anyone with the link";
  return "Only you";
}

/** Why a recording is gone, for the greyed row. */
export function deletedLabel(reason: MyRecording["deletedReason"]): string {
  switch (reason) {
    case "expired":
      return "Deleted after 10 days unshared";
    case "host":
      return "Deleted by you";
    case "suspension":
    case "staff":
      return "Removed by Inner Circle Nepal";
    default:
      return "Deleted";
  }
}

/** The title to show; the room's title, or a dated fallback. */
export function recordingTitle(rec: Pick<MyRecording, "title" | "recordedAt">): string {
  const t = rec.title?.trim();
  return t ? t : `Recording, ${recordedOn(rec.recordedAt)}`;
}
