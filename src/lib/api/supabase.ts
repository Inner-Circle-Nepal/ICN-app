import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  isSupabaseConfigured,
} from "@/constants/config";
import { sameBackend, type BackendConfig } from "./backendConfig";
import { getRememberedBackend, rememberBackend } from "@/lib/storage/backendConfig";

/**
 * Anonymous, session-free Supabase client for reading published content.
 *
 * Mirrors `site/src/lib/supabase/public.ts` with an explicit request timeout
 * so poor mobile network conditions fail fast and allow TanStack Query to
 * retry or serve cached data.
 */

let cachedClient: SupabaseClient | null = null;

/** Built into this build (EAS production variables): the fallback. */
const BUILT_IN: BackendConfig | null = isSupabaseConfigured
  ? { url: SUPABASE_URL.replace(/\/+$/, ""), key: SUPABASE_ANON_KEY }
  : null;

/**
 * The project every Supabase read and write goes to: what the site last
 * named (remembered across launches), else the built-in one. See
 * src/lib/api/backendConfig.ts for why and for the checks.
 */
let active: BackendConfig | null = BUILT_IN;
let generation = 0;
const listeners = new Set<() => void>();

export function getActiveBackend(): BackendConfig | null {
  return active;
}

/** Changes whenever the project changes, for `useSyncExternalStore`. */
export function getBackendGeneration(): number {
  return generation;
}

export function onBackendChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function switchTo(config: BackendConfig): boolean {
  if (sameBackend(active, config)) return false;
  const old = cachedClient;
  active = config;
  cachedClient = null;
  generation += 1;
  // Realtime holds a socket to the old project; screens resubscribe on the
  // change (useLiveRoomUpdates), so drop everything left on it.
  if (old) void old.removeAllChannels().catch(() => {});
  for (const l of listeners) l();
  return true;
}

let loaded: Promise<void> | null = null;

/**
 * Switch to the remembered project, before any screen reads. Call once at
 * start-up and wait for it (app/_layout.tsx); safe to call again.
 */
export function loadRememberedBackend(): Promise<void> {
  loaded ??= getRememberedBackend().then((remembered) => {
    if (remembered) switchTo(remembered);
  });
  return loaded;
}

/**
 * Use the project the site named (already checked by parseBackendConfig).
 * Remembers it and returns true when it is a change, so the caller can
 * refetch and re-register for push.
 */
export async function applyBackendFromSite(config: BackendConfig): Promise<boolean> {
  await loadRememberedBackend();
  if (!switchTo(config)) return false;
  await rememberBackend(config);
  return true;
}

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * `fetch` that gives up after `REQUEST_TIMEOUT_MS`, and still honours a
 * caller's own abort.
 *
 * The timeout and the caller's signal are combined rather than chosen between.
 * Preferring `init.signal` when one was supplied — as this did — left the
 * timer running against a controller nothing was listening to, so every
 * request that carried a cancellation signal had no timeout at all. Those are
 * exactly the requests a screen cancels on navigation, which on a stalled
 * mobile connection is where hanging longest hurts most.
 */
function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const callerSignal = init?.signal;

  const timer = setTimeout(() => controller.abort(new Error("Request timed out")), REQUEST_TIMEOUT_MS);

  const forwardAbort = () => controller.abort(callerSignal?.reason);
  if (callerSignal) {
    if (callerSignal.aborted) forwardAbort();
    else callerSignal.addEventListener("abort", forwardAbort, { once: true });
  }

  return fetch(input, { ...init, signal: controller.signal }).finally(() => {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", forwardAbort);
  });
}

export function getPublicSupabase(): SupabaseClient | null {
  if (!active) return null;
  if (cachedClient) return cachedClient;

  cachedClient = createClient(active.url, active.key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: fetchWithTimeout,
    },
    /*
     * supabase-js 2.1xx retries a failed read itself (3 times, waiting 1, 2
     * and 4 s), under TanStack Query's own retries: offline, a screen spun for
     * 20-25 s before showing its error. Retrying is decided in one place, the
     * query client (`src/lib/query/queryClient.ts`).
     */
    db: { retry: false },
  });

  return cachedClient;
}
