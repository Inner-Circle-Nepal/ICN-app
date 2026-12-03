/**
 * Whether an error is Clerk's `ClerkOfflineError`.
 *
 * Since Clerk Core 3 (`@clerk/expo` 3+), `getToken()` throws this when the
 * phone is offline instead of returning `null`. `null` still means "signed
 * out", so the two must not be confused: an offline reader is told to check
 * their connection, never to sign in.
 *
 * Checked by its error code rather than `ClerkOfflineError.is()`, so the API
 * clients that call this don't import Clerk and stay importable in tests.
 */
export function isClerkOffline(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "clerk_offline"
  );
}
