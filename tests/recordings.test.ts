import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Your recordings: the API client (which answers mean "not found" and which
 * are failures) and the words the screens show.
 */

vi.mock("@/constants/config", () => ({ SITE_URL: "https://site.test" }));

import {
  ReaderApiError,
  deleteMyRecording,
  getMyRecording,
  getMyRecordings,
  getSharedRecording,
  setRecordingVisibility,
  type MyRecording,
} from "@/lib/api/readerProfile";
import {
  audienceLabel,
  clockTime,
  deletedLabel,
  expiresSoon,
  expiryLabel,
  isSaving,
  lengthLabel,
  recordingTitle,
} from "@/features/recordings/format";

const getToken = async () => "token";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const rec: MyRecording = {
  id: "0b6c1c9e-1111-4222-8333-444455556666",
  title: "Budget talk",
  roomSlug: "budget-talk-ab12",
  status: "complete",
  recordedAt: "2026-12-18T10:00:00.000Z",
  endedAt: "2026-12-18T10:42:00.000Z",
  durationMs: 42 * 60_000,
  sizeBytes: 10_000_000,
  visibility: "private",
  shareUrl: null,
  sharedAt: null,
  publishedAt: null,
  expiresAt: "2026-12-28T10:42:00.000Z",
  deleted: false,
  deletedReason: null,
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

describe("recordings client", () => {
  it("lists the reader's recordings with their session", async () => {
    const fetch = reply(200, { ok: true, recordings: [rec] });
    expect(await getMyRecordings(getToken)).toEqual([rec]);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://site.test/api/reader/recordings");
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer token");
  });

  it("gets one recording with its playback link", async () => {
    reply(200, { ok: true, recording: { ...rec, audioUrl: "https://storage.test/a.ogg?sig" } });
    expect((await getMyRecording(getToken, rec.id))?.audioUrl).toBe("https://storage.test/a.ogg?sig");
  });

  it("returns null only for the site's recording_not_found", async () => {
    reply(404, { ok: false, error: "That recording isn't available.", reason: "recording_not_found" });
    expect(await getMyRecording(getToken, rec.id)).toBeNull();
    reply(404, "<html>Not Found</html>");
    await expect(getMyRecording(getToken, rec.id)).rejects.toBeInstanceOf(ReaderApiError);
  });

  it("sends the visibility action and returns the recording as it now is", async () => {
    const shared = { ...rec, visibility: "shared", shareUrl: "https://icn.news/recording/tok" };
    const fetch = reply(200, { ok: true, recording: shared });
    expect((await setRecordingVisibility(getToken, rec.id, "share")).shareUrl).toBe(
      "https://icn.news/recording/tok",
    );
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(`https://site.test/api/reader/recordings/${rec.id}`);
    expect(init?.method).toBe("PATCH");
    expect(JSON.parse(String(init?.body))).toEqual({ action: "share" });
  });

  it("passes the server's refusal through with its reason and message", async () => {
    reply(409, {
      ok: false,
      error: "The recording is still being saved. Try again in a moment.",
      reason: "recording_not_ready",
    });
    await expect(deleteMyRecording(getToken, rec.id)).rejects.toMatchObject({
      reason: "recording_not_ready",
      status: 409,
      message: "The recording is still being saved. Try again in a moment.",
    });
  });
});

describe("shared recording client", () => {
  const shared = {
    id: rec.id,
    title: "Budget talk",
    durationMs: 42 * 60_000,
    recordedAt: rec.recordedAt,
    host: { username: "host_one", displayName: "Host One", avatarUrl: null },
    audioUrl: "https://storage.test/a.ogg?sig",
  };

  it("asks without a session, for anyone with the link", async () => {
    const fetch = reply(200, { ok: true, recording: shared });
    expect(await getSharedRecording("uitestsharetoken0000001")).toEqual(shared);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://site.test/api/recordings/shared/uitestsharetoken0000001");
    expect((init?.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it("escapes the token into one path segment", async () => {
    const fetch = reply(404, { ok: false, error: "x", reason: "recording_not_found" });
    await getSharedRecording("a/b?c");
    expect(fetch.mock.calls[0][0]).toBe("https://site.test/api/recordings/shared/a%2Fb%3Fc");
  });

  it("is null only for the site's recording_not_found; other failures are errors", async () => {
    reply(404, { ok: false, error: "That recording isn't available.", reason: "recording_not_found" });
    expect(await getSharedRecording("uitestsharetoken0000001")).toBeNull();
    reply(404, "<html>Not Found</html>");
    await expect(getSharedRecording("uitestsharetoken0000001")).rejects.toBeInstanceOf(ReaderApiError);
    reply(429, { ok: false, error: "Too many requests. Please wait a moment.", reason: "rate_limited" });
    await expect(getSharedRecording("uitestsharetoken0000001")).rejects.toMatchObject({ status: 429 });
  });
});

describe("recording words", () => {
  it("formats clock times", () => {
    expect(clockTime(0)).toBe("0:00");
    expect(clockTime(31.9)).toBe("0:31");
    expect(clockTime(42 * 60 + 7)).toBe("42:07");
    expect(clockTime(3600 + 5 * 60 + 9)).toBe("1:05:09");
    expect(clockTime(-3)).toBe("0:00");
    expect(clockTime(NaN)).toBe("0:00");
  });

  it("says how long a recording is", () => {
    expect(lengthLabel(null)).toBeNull();
    expect(lengthLabel(20_000)).toBe("under a minute");
    expect(lengthLabel(42 * 60_000)).toBe("42 min");
    expect(lengthLabel(60 * 60_000)).toBe("1 h");
    expect(lengthLabel(65 * 60_000)).toBe("1 h 5 min");
  });

  it("counts down to deletion without promising more time than there is", () => {
    const now = Date.parse("2026-12-18T12:00:00.000Z");
    const at = (ms: number) => new Date(now + ms).toISOString();
    expect(expiryLabel(null, now)).toBeNull();
    expect(expiryLabel(at(9 * DAY + 23 * HOUR), now)).toBe("in 9 days");
    expect(expiryLabel(at(DAY + 5 * HOUR), now)).toBe("tomorrow");
    expect(expiryLabel(at(5 * HOUR + 59 * 60_000), now)).toBe("in 5 hours");
    expect(expiryLabel(at(HOUR), now)).toBe("in 1 hour");
    expect(expiryLabel(at(10 * 60_000), now)).toBe("within the hour");
    expect(expiryLabel(at(-HOUR), now)).toBe("within the hour");
  });

  it("marks two days or less as soon, like the site's warnings", () => {
    const now = Date.parse("2026-12-18T12:00:00.000Z");
    expect(expiresSoon(new Date(now + 2 * DAY).toISOString(), now)).toBe(true);
    expect(expiresSoon(new Date(now + 2 * DAY + 1).toISOString(), now)).toBe(false);
    expect(expiresSoon(null, now)).toBe(false);
  });

  it("says who can hear it", () => {
    expect(audienceLabel(rec)).toBe("Only you");
    expect(audienceLabel({ shareUrl: "u", publishedAt: null })).toBe("Anyone with the link");
    expect(audienceLabel({ shareUrl: null, publishedAt: "t" })).toBe("Your followers");
    expect(audienceLabel({ shareUrl: "u", publishedAt: "t" })).toBe(
      "Your followers and anyone with the link",
    );
  });

  it("knows a recording still being saved", () => {
    expect(isSaving(rec)).toBe(false);
    expect(isSaving({ status: "stopping", deleted: false })).toBe(true);
    expect(isSaving({ status: "active", deleted: true })).toBe(false);
  });

  it("explains a deletion and falls back to a dated title", () => {
    expect(deletedLabel("expired")).toBe("Deleted after 10 days unshared");
    expect(deletedLabel("host")).toBe("Deleted by you");
    expect(deletedLabel("staff")).toBe("Removed by Inner Circle Nepal");
    expect(recordingTitle({ title: "  ", recordedAt: rec.recordedAt })).toBe("Recording, 18 Dec 2026");
    expect(recordingTitle(rec)).toBe("Budget talk");
  });
});
