/**
 * The list of recordings saved on this phone: pure, so it is tested without
 * React Native. The store (`savedRecordings.ts`) keeps it in AsyncStorage and
 * the audio files in the app's documents folder.
 *
 * One entry per recording id. Two kinds:
 *   host    the reader's own recording, saved from Your recordings. Kept when
 *           the server deletes it after 10 days (that is how a host keeps one
 *           longer); removed when the host presses Delete.
 *   shared  saved from an `icn.news/recording/<token>` link. Removed as soon
 *           as that link answers 404 (turned off, deleted, host suspended).
 * The same recording saved both ways stays one file, and host wins: a host
 * who saved their own link must not lose the copy when they stop sharing.
 *
 * Decided by the user, 2026-12-21.
 */

export type SavedKind = "host" | "shared";

export interface SavedHost {
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}

export interface SavedRecording {
  id: string;
  kind: SavedKind;
  /** The link it was saved from (shared), or null. */
  token: string | null;
  title: string | null;
  recordedAt: string;
  durationMs: number | null;
  /** Who hosted it; null for the reader's own. */
  host: SavedHost | null;
  /** The room's banner, for the system player (the logo when absent). */
  bannerUrl?: string | null;
  /** The file's name in the saved-recordings folder. */
  fileName: string;
  sizeBytes: number;
  savedAt: string;
}

/** What a screen knows when the reader presses Save. */
export type SaveRequest = Omit<SavedRecording, "fileName" | "sizeBytes" | "savedAt">;

/** The file for a recording. Ids are UUIDs; anything else is made safe. */
export function savedFileName(id: string): string {
  return `${id.replace(/[^A-Za-z0-9_-]/g, "_")}.ogg`;
}

const isString = (v: unknown): v is string => typeof v === "string";
const isNullableString = (v: unknown): v is string | null => v === null || typeof v === "string";

function parseHost(v: unknown): SavedHost | null | undefined {
  if (v === null) return null;
  if (!v || typeof v !== "object") return undefined;
  const h = v as Record<string, unknown>;
  if (!isString(h.username) || !isNullableString(h.displayName) || !isNullableString(h.avatarUrl)) {
    return undefined;
  }
  return { username: h.username, displayName: h.displayName, avatarUrl: h.avatarUrl };
}

/** The stored list, keeping only well-formed entries (a bad one never breaks Saved). */
export function parseSavedIndex(raw: string | null): SavedRecording[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: SavedRecording[] = [];
  const seen = new Set<string>();
  for (const item of data) {
    if (!item || typeof item !== "object") continue;
    const e = item as Record<string, unknown>;
    const host = parseHost(e.host);
    if (
      !isString(e.id) ||
      seen.has(e.id) ||
      (e.kind !== "host" && e.kind !== "shared") ||
      !isNullableString(e.token) ||
      (e.kind === "shared" && !e.token) ||
      !isNullableString(e.title) ||
      !isString(e.recordedAt) ||
      !(e.durationMs === null || typeof e.durationMs === "number") ||
      host === undefined ||
      !(e.bannerUrl === undefined || isNullableString(e.bannerUrl)) ||
      !isString(e.fileName) ||
      typeof e.sizeBytes !== "number" ||
      !isString(e.savedAt)
    ) {
      continue;
    }
    seen.add(e.id);
    out.push({
      id: e.id,
      kind: e.kind,
      token: e.token,
      title: e.title,
      recordedAt: e.recordedAt,
      durationMs: e.durationMs as number | null,
      host,
      bannerUrl: (e.bannerUrl as string | null | undefined) ?? null,
      fileName: e.fileName,
      sizeBytes: e.sizeBytes,
      savedAt: e.savedAt,
    });
  }
  return out;
}

/** Newest saved first. */
export function addSaved(list: SavedRecording[], entry: SavedRecording): SavedRecording[] {
  return [entry, ...list.filter((e) => e.id !== entry.id)];
}

/**
 * The host opened their own recording, which is on the phone from a shared
 * link: make it theirs, so stopping the link doesn't remove it. Same list
 * object when nothing changes.
 */
export function claimAsHost(list: SavedRecording[], id: string): SavedRecording[] {
  const e = list.find((x) => x.id === id);
  if (!e || e.kind === "host") return list;
  return list.map((x) => (x.id === id ? { ...x, kind: "host" as const, token: null, host: null } : x));
}

/** The shared copies to drop now that `token` answers 404 (never a host's own). */
export function droppedByDeadLink(list: SavedRecording[], token: string): SavedRecording[] {
  return list.filter((e) => e.kind === "shared" && e.token === token);
}

export function findByToken(list: SavedRecording[], token: string): SavedRecording | undefined {
  return list.find((e) => e.kind === "shared" && e.token === token);
}

/** "14 MB", "800 KB": what saving costs on the phone. */
export function sizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  const mb = bytes / 1_000_000;
  return mb < 10 ? `${mb.toFixed(1)} MB` : `${Math.round(mb)} MB`;
}

/** 0–1 while the size is known, null while it isn't (no Content-Length). */
export function progressFraction(bytesWritten: number, totalBytes: number): number | null {
  if (!(totalBytes > 0)) return null;
  return Math.min(1, Math.max(0, bytesWritten / totalBytes));
}
