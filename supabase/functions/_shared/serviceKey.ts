// The key the push senders use to read and write past row-level security.
//
// Supabase injects the new-style secret keys as SUPABASE_SECRET_KEYS, a JSON
// object keyed by key name ({"default": "sb_secret_…"}). SUPABASE_SERVICE_ROLE_KEY
// carries the legacy service_role JWT, which retires early 2027 and is switched
// off in our project once nothing uses it, so it is only a fallback for where the
// new variable is missing (the local stack may not set it).
//
// Pure (takes the env getter) so it can be tested outside Deno.

export function serviceKey(env: (name: string) => string | undefined): string {
  const raw = env("SUPABASE_SECRET_KEYS");
  if (raw) {
    let keys: unknown;
    try {
      keys = JSON.parse(raw);
    } catch {
      throw new Error("SUPABASE_SECRET_KEYS is not JSON");
    }
    const key = (keys as Record<string, unknown> | null)?.["default"];
    if (typeof key === "string" && key.length > 0) return key;
    throw new Error("SUPABASE_SECRET_KEYS has no default key");
  }
  const legacy = env("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  throw new Error("no service key: neither SUPABASE_SECRET_KEYS nor SUPABASE_SERVICE_ROLE_KEY is set");
}
