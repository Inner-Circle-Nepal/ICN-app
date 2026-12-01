/**
 * Which Supabase project the app reads from, and the checks on what the site
 * hands out.
 *
 * Up to 1.3.4 the project's address and public key were built into the app
 * (EAS production variables), so moving the database meant forcing every
 * reader to update. From 1.3.5 the built-in values are only the fallback: on
 * each launch the app asks the site (`GET /api/app/version`, field
 * `supabase`) for the current project, remembers the answer, and switches
 * (src/lib/api/supabase.ts). Moving the database is then a setting on the
 * site. The vault's Deferred work/11 explains the wider plan.
 *
 * Because the site's answer decides where every phone reads news from, the
 * app accepts only:
 *   - https addresses on Supabase (`*.supabase.co`) or our own domain
 *     (`icn.news` and its subdomains, for a future address of our own);
 *   - a public key: a publishable key (`sb_publishable_…`) or a legacy JWT
 *     whose role is `anon`. Never a secret or service-role key.
 * Anything else is ignored and the app keeps what it has. Development builds
 * also accept the laptop's local Supabase over http (`localhost`,
 * `127.0.0.1`, `10.0.2.2`), so a test phone can be pointed back at the local
 * backend; store builds never do.
 *
 * React-free so it can be unit tested.
 */

export interface BackendConfig {
  /** Project address, no trailing slash, e.g. `https://abc.supabase.co`. */
  url: string;
  /** Public key: `sb_publishable_…` or a legacy `anon` JWT. */
  key: string;
}

const PUBLISHABLE = /^sb_publishable_[A-Za-z0-9_-]{10,}$/;
const JWT = /^[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+$/;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "10.0.2.2"]);

function isDevBuild(): boolean {
  return typeof __DEV__ !== "undefined" && __DEV__ === true;
}

function allowedHost(host: string): boolean {
  const h = host.toLowerCase();
  return h.endsWith(".supabase.co") || h === "icn.news" || h.endsWith(".icn.news");
}

/** The JWT's `role` claim, or null when it can't be read. */
function jwtRole(token: string): string | null {
  const m = JWT.exec(token);
  if (!m) return null;
  try {
    const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { role?: unknown };
    return typeof payload.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

/** Whether `key` is a key meant to be public. */
export function isPublicKey(key: string): boolean {
  if (PUBLISHABLE.test(key)) return true;
  return jwtRole(key) === "anon";
}

/** A checked config, or null when anything about `raw` is off. */
export function parseBackendConfig(raw: unknown): BackendConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const { url, key } = raw as { url?: unknown; key?: unknown };
  if (typeof url !== "string" || typeof key !== "string") return null;

  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  const local = isDevBuild() && parsed.protocol === "http:" && LOCAL_HOSTS.has(parsed.hostname);
  if (!local) {
    if (parsed.protocol !== "https:") return null;
    if (!allowedHost(parsed.host)) return null;
  }
  // Only the origin: a path, query or credentials have no business here.
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;
  if (parsed.pathname !== "/" && parsed.pathname !== "") return null;

  const k = key.trim();
  if (!isPublicKey(k)) return null;

  return { url: parsed.origin, key: k };
}

export function sameBackend(a: BackendConfig | null, b: BackendConfig | null): boolean {
  return a?.url === b?.url && a?.key === b?.key;
}
