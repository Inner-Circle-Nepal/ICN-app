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

/**
 * Whether a Clerk call (sending or checking a sign-in code) failed because
 * Clerk couldn't be reached, rather than because Clerk said no.
 *
 * Clerk's own refusals carry an `errors` list (`form_identifier_not_found`,
 * a wrong code, a rate limit) and are shown as Clerk words them. A failed
 * connection has no such list: clerk-js throws a runtime error with code
 * `network_error` or `clerk_offline`, or a plain `Error` whose message
 * starts "Network error at …"; React Native's fetch throws "Network request
 * failed". Those must read as a connection problem, not "We could not send a
 * code to that address".
 */
export function isClerkUnreachable(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, errors, message } = error as {
    code?: unknown;
    errors?: unknown;
    message?: unknown;
  };
  if (Array.isArray(errors) && errors.length > 0) return false;
  if (code === "network_error" || code === "clerk_offline") return true;
  return typeof message === "string" && /network (error|request failed)/i.test(message);
}
