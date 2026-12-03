import { SITE_URL } from "@/constants/config";

const TIMEOUT_MS = 5000;

/**
 * Whether the phone can reach our site right now.
 *
 * For actions that must not half-happen offline, asked just before them.
 * Signing out offline ends the session on the phone while Clerk's servers keep
 * it, and leaves the phone linked to the reader's follow alerts; refusing up
 * front is better than a state the reader can't see.
 *
 * Any HTTP answer counts, even an error page: the question is the connection,
 * not the site's health. `/api/app/version` is public, small and already asked
 * on every launch.
 */
export async function canReachSite(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    await fetch(`${SITE_URL}/api/app/version`, { signal: controller.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
