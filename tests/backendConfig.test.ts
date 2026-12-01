import { afterEach, describe, expect, it, vi } from "vitest";

import { isPublicKey, parseBackendConfig, sameBackend } from "@/lib/api/backendConfig";
import { getAppVersionInfo } from "@/lib/api/appVersion";

const b64url = (o: object) =>
  Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const jwt = (role: string) => `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ iss: "supabase", role })}.c2lnbmF0dXJl`;
const PUBLISHABLE = "sb_publishable_AbCdEf123456_xyz";

describe("parseBackendConfig: what the app accepts from the site", () => {
  it("accepts a Supabase project with a publishable key, keeping only the origin", () => {
    expect(parseBackendConfig({ url: "https://upetbmqcgkqiwaivyjeb.supabase.co/", key: PUBLISHABLE })).toEqual({
      url: "https://upetbmqcgkqiwaivyjeb.supabase.co",
      key: PUBLISHABLE,
    });
  });

  it("accepts a legacy anon key, and our own domain for a future address", () => {
    expect(parseBackendConfig({ url: "https://db.icn.news", key: jwt("anon") })?.url).toBe("https://db.icn.news");
  });

  it("refuses anything that isn't a public key", () => {
    expect(isPublicKey(jwt("service_role"))).toBe(false);
    expect(isPublicKey("sb_secret_AbCdEf123456_xyz")).toBe(false);
    expect(isPublicKey("not-a-key")).toBe(false);
    expect(parseBackendConfig({ url: "https://abc.supabase.co", key: jwt("service_role") })).toBeNull();
    expect(parseBackendConfig({ url: "https://abc.supabase.co", key: "sb_secret_AbCdEf123456_xyz" })).toBeNull();
  });

  it("refuses addresses outside Supabase and our domain, or not over https", () => {
    for (const url of [
      "http://abc.supabase.co",
      "https://evil.example.com",
      "https://supabase.co.evil.com",
      "https://icn.news.evil.com",
      "https://abc.supabase.co/rest/v1",
      "https://user:pw@abc.supabase.co",
      "https://abc.supabase.co?x=1",
      "not a url",
    ]) {
      expect(parseBackendConfig({ url, key: PUBLISHABLE }), url).toBeNull();
    }
  });

  it("accepts the laptop's local Supabase only in development builds", () => {
    const local = { url: "http://127.0.0.1:54321", key: jwt("anon") };
    expect(parseBackendConfig(local)).toBeNull();
    vi.stubGlobal("__DEV__", true);
    try {
      expect(parseBackendConfig(local)?.url).toBe("http://127.0.0.1:54321");
      expect(parseBackendConfig({ ...local, url: "http://evil.example.com" })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("refuses malformed answers", () => {
    for (const raw of [null, undefined, "x", 42, {}, { url: "https://abc.supabase.co" }, { key: PUBLISHABLE }]) {
      expect(parseBackendConfig(raw)).toBeNull();
    }
  });

  it("compares configs by address and key", () => {
    const a = { url: "https://a.supabase.co", key: PUBLISHABLE };
    expect(sameBackend(a, { ...a })).toBe(true);
    expect(sameBackend(a, { ...a, key: jwt("anon") })).toBe(false);
    expect(sameBackend(null, null)).toBe(true);
    expect(sameBackend(a, null)).toBe(false);
  });
});

describe("getAppVersionInfo: the database field", () => {
  afterEach(() => vi.unstubAllGlobals());

  const answer = (body: object) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, minVersion: {}, storeUrl: {}, ...body }))));

  it("passes on a project the site names", async () => {
    answer({ supabase: { url: "https://upetbmqcgkqiwaivyjeb.supabase.co", key: PUBLISHABLE } });
    expect((await getAppVersionInfo())?.supabase).toEqual({
      url: "https://upetbmqcgkqiwaivyjeb.supabase.co",
      key: PUBLISHABLE,
    });
  });

  it("is null when the site names none (keep what you have) or one that fails the checks", async () => {
    answer({});
    expect((await getAppVersionInfo())?.supabase).toBeNull();
    answer({ supabase: { url: "https://evil.example.com", key: PUBLISHABLE } });
    const info = await getAppVersionInfo();
    expect(info?.supabase).toBeNull();
    // The rest of the answer still counts.
    expect(info?.storeUrl.android).toContain("news.icn.mobile");
  });
});
