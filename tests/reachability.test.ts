import { afterEach, describe, expect, it, vi } from "vitest";

/** Signing out and deleting an account are refused when this says no. */

vi.mock("@/constants/config", () => ({ SITE_URL: "https://site.test" }));

import { canReachSite } from "@/lib/api/reachability";

afterEach(() => vi.unstubAllGlobals());

describe("canReachSite", () => {
  it("is true for any answer from the site, even an error page", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 503 })));
    expect(await canReachSite()).toBe(true);
  });

  it("is false when the request can't be made", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Network request failed");
      }),
    );
    expect(await canReachSite()).toBe(false);
  });

  it("asks the public version route", async () => {
    const fetch = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    await canReachSite();
    expect(fetch).toHaveBeenCalledWith("https://site.test/api/app/version", expect.anything());
  });
});
