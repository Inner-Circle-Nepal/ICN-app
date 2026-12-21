import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Recordings saved on the phone (step 5): the list's rules (what a dead link
 * removes, host wins) and the store (download to `.part`, rename, list;
 * nothing left behind on failure; Delete and dead links remove the file).
 */

const h = vi.hoisted(() => {
  const storage = new Map<string, string>();
  /** Paths that exist, with their size. */
  const files = new Map<string, number>();
  const download = { fail: false, size: 1234 };
  const shared = { answer: null as unknown };
  return { storage, files, download, shared };
});

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (k: string) => h.storage.get(k) ?? null,
    setItem: async (k: string, v: string) => void h.storage.set(k, v),
  },
}));

vi.mock("@/lib/api/readerProfile", () => ({
  getSharedRecording: vi.fn(async () => h.shared.answer),
}));

vi.mock("@/lib/files/module", () => {
  const join = (...parts: (string | { uri: string })[]) =>
    parts.map((p) => (typeof p === "string" ? p : p.uri)).join("/");
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(...parts);
    }
    create() {}
  }
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(...parts);
    }
    get exists() {
      return h.files.has(this.uri);
    }
    get size() {
      return h.files.get(this.uri) ?? 0;
    }
    delete() {
      h.files.delete(this.uri);
    }
    rename(name: string) {
      const size = h.files.get(this.uri) ?? 0;
      h.files.delete(this.uri);
      this.uri = this.uri.replace(/[^/]+$/, name);
      h.files.set(this.uri, size);
    }
    static async downloadFileAsync(
      _url: string,
      dest: File,
      opts: { onProgress?: (p: { bytesWritten: number; totalBytes: number }) => void },
    ) {
      h.files.set(dest.uri, 0);
      opts.onProgress?.({ bytesWritten: 500, totalBytes: 1000 });
      if (h.download.fail) throw new Error("network");
      h.files.set(dest.uri, h.download.size);
      return dest;
    }
  }
  const mod = { File, Directory, Paths: { document: new Directory("file:///docs") } };
  return { fileSystemModule: () => mod };
});

import {
  addSaved,
  claimAsHost,
  droppedByDeadLink,
  findByToken,
  parseSavedIndex,
  progressFraction,
  savedFileName,
  sizeLabel,
  type SavedRecording,
} from "@/features/recordings/savedIndex";

const ID = "0b6c1c9e-1111-4222-8333-444455556666";

const entry = (over: Partial<SavedRecording> = {}): SavedRecording => ({
  id: ID,
  kind: "shared",
  token: "tok1",
  title: "Budget talk",
  recordedAt: "2026-12-18T10:00:00.000Z",
  durationMs: 2_520_000,
  host: { username: "hari", displayName: "Hari", avatarUrl: null },
  fileName: `${ID}.ogg`,
  sizeBytes: 1234,
  savedAt: "2026-12-21T10:00:00.000Z",
  ...over,
});

describe("saved recordings: the list", () => {
  it("keeps well-formed entries and drops broken ones and duplicates", () => {
    const good = entry();
    const raw = JSON.stringify([
      good,
      { ...good }, // same id again
      { ...entry({ id: "b" }), kind: "other" },
      { ...entry({ id: "c" }), token: null }, // shared without a link
      { ...entry({ id: "d" }), sizeBytes: "big" },
      entry({ id: "e", kind: "host", token: null, host: null }),
      42,
    ]);
    expect(parseSavedIndex(raw).map((e) => e.id)).toEqual([ID, "e"]);
    expect(parseSavedIndex("not json")).toEqual([]);
    expect(parseSavedIndex(null)).toEqual([]);
    expect(parseSavedIndex('{"a":1}')).toEqual([]);
  });

  it("a dead link removes only shared copies from that link, never the host's own", () => {
    const list = [
      entry(),
      entry({ id: "other", token: "tok2", fileName: "other.ogg" }),
      entry({ id: "mine", kind: "host", token: null, host: null }),
    ];
    expect(droppedByDeadLink(list, "tok1").map((e) => e.id)).toEqual([ID]);
    expect(droppedByDeadLink(list, "nope")).toEqual([]);
  });

  it("host wins: a copy saved from the host's own link becomes theirs", () => {
    const list = [entry()];
    const claimed = claimAsHost(list, ID);
    expect(claimed[0]).toMatchObject({ kind: "host", token: null, host: null });
    expect(droppedByDeadLink(claimed, "tok1")).toEqual([]);
    expect(claimAsHost(claimed, ID)).toBe(claimed);
    expect(claimAsHost(list, "unknown")).toBe(list);
  });

  it("finds a shared copy by its link, newest saved first", () => {
    const list = addSaved([entry({ id: "old", token: "tok0" })], entry());
    expect(list.map((e) => e.id)).toEqual([ID, "old"]);
    expect(findByToken(list, "tok0")?.id).toBe("old");
    expect(findByToken([entry({ kind: "host", token: "tok1" })], "tok1")).toBeUndefined();
    expect(addSaved(list, entry({ title: "New" })).filter((e) => e.id === ID)).toHaveLength(1);
  });

  it("words and numbers", () => {
    expect(savedFileName(ID)).toBe(`${ID}.ogg`);
    expect(savedFileName("../x")).toBe("___x.ogg");
    expect(sizeLabel(14_400_000)).toBe("14 MB");
    expect(sizeLabel(2_340_000)).toBe("2.3 MB");
    expect(sizeLabel(800_000)).toBe("800 KB");
    expect(sizeLabel(0)).toBe("");
    expect(progressFraction(250, 1000)).toBe(0.25);
    expect(progressFraction(250, -1)).toBeNull();
    expect(progressFraction(2000, 1000)).toBe(1);
  });
});

describe("saved recordings: the store", () => {
  beforeEach(() => {
    vi.resetModules();
    h.storage.clear();
    h.files.clear();
    h.download.fail = false;
    h.shared.answer = null;
  });

  const load = () => import("@/features/recordings/savedRecordings");
  const meta = { id: ID, kind: "shared" as const, token: "tok1", title: "Budget talk", recordedAt: "2026-12-18T10:00:00.000Z", durationMs: 1000, host: null };
  const stored = () => parseSavedIndex(h.storage.get("icn-saved-recordings-v1") ?? null);

  it("downloads to a .part file, renames it, and lists it", async () => {
    const s = await load();
    const saved = await s.saveRecording(meta, "https://storage.test/a.ogg?sig=1");
    expect(saved).toMatchObject({ id: ID, fileName: `${ID}.ogg`, sizeBytes: 1234 });
    expect([...h.files.keys()]).toEqual([`file:///docs/recordings/${ID}.ogg`]);
    expect(stored().map((e) => e.id)).toEqual([ID]);
    expect(s.savedFileUri(saved)).toBe(`file:///docs/recordings/${ID}.ogg`);
  });

  it("a failed download leaves nothing behind", async () => {
    h.download.fail = true;
    const s = await load();
    await expect(s.saveRecording(meta, "https://storage.test/a.ogg")).rejects.toThrow("network");
    expect(h.files.size).toBe(0);
    expect(stored()).toEqual([]);
  });

  it("drops listed copies whose file has gone", async () => {
    h.storage.set("icn-saved-recordings-v1", JSON.stringify([entry(), entry({ id: "gone", token: "t2", fileName: "gone.ogg" })]));
    h.files.set(`file:///docs/recordings/${ID}.ogg`, 1234);
    const s = await load();
    await s.loadSavedRecordings();
    expect(stored().map((e) => e.id)).toEqual([ID]);
  });

  it("a dead link removes the shared copy and its file; the host's own stays", async () => {
    h.storage.set(
      "icn-saved-recordings-v1",
      JSON.stringify([entry(), entry({ id: "mine", kind: "host", token: null, host: null, fileName: "mine.ogg" })]),
    );
    h.files.set(`file:///docs/recordings/${ID}.ogg`, 1);
    h.files.set("file:///docs/recordings/mine.ogg", 1);
    const s = await load();
    await s.dropDeadLink("tok1");
    expect(stored().map((e) => e.id)).toEqual(["mine"]);
    expect([...h.files.keys()]).toEqual(["file:///docs/recordings/mine.ogg"]);
  });

  it("checking the saved links drops 404s, keeps working links, and asks each at most every 10 minutes", async () => {
    h.storage.set("icn-saved-recordings-v1", JSON.stringify([entry()]));
    h.files.set(`file:///docs/recordings/${ID}.ogg`, 1);
    const api = await import("@/lib/api/readerProfile");
    const s = await load();

    h.shared.answer = { id: ID };
    await s.checkSavedLinks(1_000_000);
    expect(stored()).toHaveLength(1);

    h.shared.answer = null;
    await s.checkSavedLinks(1_000_000 + 60_000); // too soon to ask again
    expect(stored()).toHaveLength(1);

    await s.checkSavedLinks(1_000_000 + 11 * 60_000);
    expect(stored()).toEqual([]);
    expect(vi.mocked(api.getSharedRecording)).toHaveBeenCalledTimes(2);
  });

  it("an offline check keeps the copy", async () => {
    h.storage.set("icn-saved-recordings-v1", JSON.stringify([entry()]));
    h.files.set(`file:///docs/recordings/${ID}.ogg`, 1);
    const api = await import("@/lib/api/readerProfile");
    vi.mocked(api.getSharedRecording).mockRejectedValueOnce(new Error("offline"));
    const s = await load();
    await s.checkSavedLinks(5_000_000);
    expect(stored()).toHaveLength(1);
  });

  it("Delete removes the copy (removeSavedRecording), and is safe with none", async () => {
    const s = await load();
    await s.saveRecording({ ...meta, kind: "host", token: null }, "https://storage.test/a.ogg");
    await s.removeSavedRecording(ID);
    await s.removeSavedRecording("none");
    expect(h.files.size).toBe(0);
    expect(stored()).toEqual([]);
  });
});
