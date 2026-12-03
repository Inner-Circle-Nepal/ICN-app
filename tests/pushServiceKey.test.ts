import { describe, expect, it } from "vitest";
import { serviceKey } from "../supabase/functions/_shared/serviceKey";

const env = (vars: Record<string, string>) => (name: string) => vars[name];

describe("push senders' service key", () => {
  it("uses the default new-style secret key", () => {
    expect(
      serviceKey(env({
        SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_new" }),
        SUPABASE_SERVICE_ROLE_KEY: "eyJ.legacy",
      })),
    ).toBe("sb_secret_new");
  });

  it("falls back to the legacy key only when the new variable is missing", () => {
    expect(serviceKey(env({ SUPABASE_SERVICE_ROLE_KEY: "eyJ.legacy" }))).toBe("eyJ.legacy");
  });

  it("never falls back to the legacy key when the new variable is malformed", () => {
    const legacy = { SUPABASE_SERVICE_ROLE_KEY: "eyJ.legacy" };
    expect(() => serviceKey(env({ ...legacy, SUPABASE_SECRET_KEYS: "not json" }))).toThrow(/not JSON/);
    expect(() => serviceKey(env({ ...legacy, SUPABASE_SECRET_KEYS: "{}" }))).toThrow(/no default/);
    expect(() => serviceKey(env({ ...legacy, SUPABASE_SECRET_KEYS: "null" }))).toThrow(/no default/);
  });

  it("refuses when neither is set", () => {
    expect(() => serviceKey(env({}))).toThrow(/no service key/);
  });
});
