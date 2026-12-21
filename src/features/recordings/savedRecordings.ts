import { useEffect, useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { getSharedRecording } from "@/lib/api/readerProfile";
import { fileSystemModule } from "@/lib/files/module";

import { stopIfPlayingFile } from "./nowPlaying";

import {
  addSaved,
  claimAsHost,
  droppedByDeadLink,
  findByToken,
  parseSavedIndex,
  progressFraction,
  savedFileName,
  type SaveRequest,
  type SavedRecording,
} from "./savedIndex";

/**
 * Recordings saved on this phone, to play without a connection.
 *
 * The list is in AsyncStorage; the audio files are in the app's documents
 * folder (`recordings/<id>.ogg`), which the system doesn't clear. A file is
 * downloaded to `<id>.part` and renamed only once complete, so a half-saved
 * file is never listed. Kept outside React (no provider in the root layout):
 * a download carries on when its screen is left, and every screen showing
 * that recording sees its progress.
 *
 * Rules for what stays and what goes are in `savedIndex.ts`.
 */

const INDEX_KEY = "icn-saved-recordings-v1";
const FOLDER = "recordings";

export interface SavingState {
  /** 0–1, or null while the size isn't known. */
  progress: number | null;
}

interface Snapshot {
  hydrated: boolean;
  list: SavedRecording[];
  saving: Record<string, SavingState>;
}

let snapshot: Snapshot = { hydrated: false, list: [], saving: {} };
const listeners = new Set<() => void>();
const aborts = new Map<string, AbortController>();
let loading: Promise<void> | null = null;

function emit(next: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((l) => l());
}

function folder() {
  const fs = fileSystemModule();
  return fs ? new fs.Directory(fs.Paths.document, FOLDER) : null;
}

function fileFor(entry: Pick<SavedRecording, "fileName">) {
  const fs = fileSystemModule();
  const dir = folder();
  return fs && dir ? new fs.File(dir, entry.fileName) : null;
}

/** Writes are queued so two quick changes never save an older list over a newer one. */
let writing: Promise<void> = Promise.resolve();
function persist(list: SavedRecording[]) {
  writing = writing
    .then(() => AsyncStorage.setItem(INDEX_KEY, JSON.stringify(list)))
    .catch(() => {});
  return writing;
}

/** Reads the list once, dropping entries whose file has gone (an OS restore, a failed write). */
export function loadSavedRecordings(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    let list: SavedRecording[] = [];
    try {
      list = parseSavedIndex(await AsyncStorage.getItem(INDEX_KEY));
    } catch {
      list = [];
    }
    const present = list.filter((e) => {
      try {
        return fileFor(e)?.exists ?? false;
      } catch {
        return false;
      }
    });
    // Anything saved while the list was loading stays.
    const merged = snapshot.list.reduce((acc, e) => addSaved(acc, e), present);
    emit({ hydrated: true, list: merged });
    if (present.length !== list.length) void persist(merged);
  })();
  return loading;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  void loadSavedRecordings();
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => snapshot;

/** Whether this phone can save recordings at all (not on web). */
export function canSaveRecordings(): boolean {
  return fileSystemModule() !== null;
}

/** The playable address of a saved copy. */
export function savedFileUri(entry: SavedRecording): string | null {
  try {
    return fileFor(entry)?.uri ?? null;
  } catch {
    return null;
  }
}

/**
 * Downloads a recording from its signed link and lists it. Resolves when
 * saved; rejects with `AbortError` if cancelled, or another error if the
 * download fails (nothing is left behind either way).
 */
export async function saveRecording(meta: SaveRequest, audioUrl: string): Promise<SavedRecording> {
  const fs = fileSystemModule();
  const dir = folder();
  if (!fs || !dir) throw new Error("Saving isn't available on this phone.");
  if (aborts.has(meta.id)) throw new Error("Already saving.");
  await loadSavedRecordings();

  const fileName = savedFileName(meta.id);
  const part = new fs.File(dir, `${fileName}.part`);
  const controller = new AbortController();
  aborts.set(meta.id, controller);
  emit({ saving: { ...snapshot.saving, [meta.id]: { progress: null } } });

  try {
    dir.create({ idempotent: true, intermediates: true });
    const downloaded = await fs.File.downloadFileAsync(audioUrl, part, {
      idempotent: true,
      signal: controller.signal,
      onProgress: ({ bytesWritten, totalBytes }) => {
        if (!aborts.has(meta.id)) return;
        emit({
          saving: { ...snapshot.saving, [meta.id]: { progress: progressFraction(bytesWritten, totalBytes) } },
        });
      },
    });
    const final = new fs.File(dir, fileName);
    if (final.exists) final.delete();
    downloaded.rename(fileName);
    const entry: SavedRecording = {
      ...meta,
      fileName,
      sizeBytes: final.size ?? 0,
      savedAt: new Date().toISOString(),
    };
    const list = addSaved(snapshot.list, entry);
    emit({ list });
    await persist(list);
    return entry;
  } catch (e) {
    try {
      if (part.exists) part.delete();
    } catch {
      /* nothing to tidy */
    }
    throw e;
  } finally {
    aborts.delete(meta.id);
    const saving = { ...snapshot.saving };
    delete saving[meta.id];
    emit({ saving });
  }
}

export function cancelSaving(id: string) {
  aborts.get(id)?.abort();
}

/** Deletes the phone's copy. Safe to call when there is none. */
export async function removeSavedRecording(id: string): Promise<void> {
  await loadSavedRecordings();
  cancelSaving(id);
  stopIfPlayingFile(id);
  const entry = snapshot.list.find((e) => e.id === id);
  if (!entry) return;
  try {
    const f = fileFor(entry);
    if (f?.exists) f.delete();
  } catch {
    /* the list entry goes anyway */
  }
  const list = snapshot.list.filter((e) => e.id !== id);
  emit({ list });
  await persist(list);
}

/** A shared link answered 404: its copies go (a host's own never do). */
export async function dropDeadLink(token: string): Promise<void> {
  await loadSavedRecordings();
  for (const e of droppedByDeadLink(snapshot.list, token)) await removeSavedRecording(e.id);
}

/** The host opened their own recording: a copy saved from its link becomes theirs. */
export async function claimSavedAsHost(id: string): Promise<void> {
  await loadSavedRecordings();
  const list = claimAsHost(snapshot.list, id);
  if (list === snapshot.list) return;
  emit({ list });
  await persist(list);
}

/** Each shared link is asked again at most this often. */
const LINK_CHECK_MS = 10 * 60 * 1000;
const linkCheckedAt = new Map<string, number>();

/**
 * Asks each saved shared link whether it still works, and drops the copies
 * whose link answers 404. Offline or failing requests change nothing. Called
 * when Saved comes into view.
 */
export async function checkSavedLinks(now: number): Promise<void> {
  await loadSavedRecordings();
  for (const e of snapshot.list) {
    if (e.kind !== "shared" || !e.token) continue;
    const at = linkCheckedAt.get(e.token);
    if (at !== undefined && now - at < LINK_CHECK_MS) continue;
    linkCheckedAt.set(e.token, now);
    try {
      if ((await getSharedRecording(e.token)) === null) await dropDeadLink(e.token);
    } catch {
      /* offline: keep it */
    }
  }
}

/* ------------------------------------------------------------------ hooks */

export function useSavedRecordings() {
  const s = useSyncExternalStore(subscribe, getSnapshot);
  return { hydrated: s.hydrated, list: s.list };
}

/** The phone's copy of one recording, by id, and its download while saving. */
export function useSavedRecording(id: string | null | undefined) {
  const s = useSyncExternalStore(subscribe, getSnapshot);
  return {
    hydrated: s.hydrated,
    saved: id ? s.list.find((e) => e.id === id) : undefined,
    saving: id ? s.saving[id] : undefined,
  };
}

/** The copy saved from a shared link, by its token. */
export function useSavedByToken(token: string | null | undefined) {
  const s = useSyncExternalStore(subscribe, getSnapshot);
  return { hydrated: s.hydrated, saved: token ? findByToken(s.list, token) : undefined };
}

/** Call on the host's own recording screen (see `claimSavedAsHost`). */
export function useClaimSavedAsHost(id: string, isOwn: boolean, hasCopy: boolean) {
  useEffect(() => {
    if (isOwn && hasCopy) void claimSavedAsHost(id);
  }, [id, isOwn, hasCopy]);
}
