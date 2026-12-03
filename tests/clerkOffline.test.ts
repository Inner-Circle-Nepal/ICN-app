import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Since Clerk Core 3, `getToken()` throws `ClerkOfflineError` (code
 * `clerk_offline`) when the phone is offline, where it used to return `null`.
 * The API clients must report that as a connection problem: `null` means
 * "signed out", and treating offline as signed out would tell a reader to
 * sign in (or, for the profile, send them to the signup form).
 */

vi.mock("@/constants/config", () => ({
  SITE_URL: "https://site.test",
  CHAUTARI_API_URL: "https://api.test",
}));

import { isClerkOffline } from "@/lib/auth/offline";
import { getMyProfile } from "@/lib/api/readerProfile";
import { startRoom } from "@/lib/api/chautari";

const offline = async (): Promise<string | null> => {
  throw Object.assign(new Error("Network request failed"), { code: "clerk_offline" });
};

afterEach(() => vi.unstubAllGlobals());

describe("isClerkOffline", () => {
  it("recognises Clerk's offline error by its code", async () => {
    await expect(offline()).rejects.toSatisfy(isClerkOffline);
  });

  it("ignores everything else", () => {
    expect(isClerkOffline(new Error("boom"))).toBe(false);
    expect(isClerkOffline({ code: "clerk_runtime_not_browser" })).toBe(false);
    expect(isClerkOffline(null)).toBe(false);
    expect(isClerkOffline("clerk_offline")).toBe(false);
  });
});

describe("a session token that can't be read offline", () => {
  it("is a connection problem for reader calls, not 'signed out' or 'no profile'", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(getMyProfile(offline)).rejects.toMatchObject({ reason: "offline" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("is a connection problem for Chautari calls", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(startRoom(offline, "room")).rejects.toMatchObject({ reason: "offline" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("passes any other token error through unchanged", async () => {
    const broken = async (): Promise<string | null> => {
      throw new Error("boom");
    };
    await expect(getMyProfile(broken)).rejects.toThrow("boom");
    await expect(startRoom(broken, "room")).rejects.toThrow("boom");
  });
});
