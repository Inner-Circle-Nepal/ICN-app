/**
 * Where an emailed-code sign-in or sign-up stands, and what the sign-in
 * screen does next. Pure, so the rules are tested without Clerk.
 *
 * Why this exists: Clerk uses up a code the moment it accepts it. If the
 * answer is lost on the way back (the connection drops), the phone still
 * thinks the code is unchecked, and sending it again is refused, so the
 * reader is stuck with a correct code. The screen therefore asks Clerk where
 * the attempt stands before trying again, and carries on from there: sign in
 * with the session Clerk already made, finish the account, check the code, or
 * ask for a new one.
 *
 * Field names follow Clerk's resources (`SignUpResource`, `SignInResource`);
 * the screen copies the few it needs into these snapshots.
 */

export interface SignUpSnapshot {
  id: string | null;
  status: string | null;
  emailAddress: string | null;
  /** `verifications.emailAddress.status` */
  emailStatus: string | null;
  createdSessionId: string | null;
}

export interface SignInSnapshot {
  id: string | null;
  status: string | null;
  identifier: string | null;
  /** `firstFactorVerification.strategy` */
  firstFactorStrategy: string | null;
  /** `firstFactorVerification.status` */
  firstFactorStatus: string | null;
  createdSessionId: string | null;
}

export type CodeStep =
  /** Clerk already made the session: make it the active one. */
  | { kind: "activate"; sessionId: string }
  /** Sign-up only: the email is verified, the username and password aren't filled in yet. */
  | { kind: "finish_account" }
  /** The code is still waiting to be checked. */
  | { kind: "check_code" }
  /** This attempt is over (expired, too many tries, gone): send a new code. */
  | { kind: "new_code" }
  /** Clerk wants a step this screen can't do (a second factor, a challenge). */
  | { kind: "stuck"; status: string | null };

/** A verification that can no longer take a code. */
const SPENT = new Set(["expired", "failed"]);

export function signUpStep(s: SignUpSnapshot): CodeStep {
  if (s.status === "complete") {
    return s.createdSessionId ? { kind: "activate", sessionId: s.createdSessionId } : { kind: "new_code" };
  }
  if (!s.id || s.status === "abandoned" || s.status === null) return { kind: "new_code" };
  if (s.status === "missing_requirements") {
    if (s.emailStatus === "verified") return { kind: "finish_account" };
    if (s.emailStatus && SPENT.has(s.emailStatus)) return { kind: "new_code" };
    return { kind: "check_code" };
  }
  return { kind: "stuck", status: s.status };
}

export function signInStep(s: SignInSnapshot): CodeStep {
  if (s.status === "complete") {
    return s.createdSessionId ? { kind: "activate", sessionId: s.createdSessionId } : { kind: "new_code" };
  }
  if (!s.id || s.status === null || s.status === "needs_identifier") return { kind: "new_code" };
  if (s.status === "needs_first_factor") {
    if (s.firstFactorStrategy && s.firstFactorStrategy !== "email_code") return { kind: "new_code" };
    if (s.firstFactorStatus && SPENT.has(s.firstFactorStatus)) return { kind: "new_code" };
    return { kind: "check_code" };
  }
  return { kind: "stuck", status: s.status };
}

/**
 * The code step to open the screen on, when Clerk still holds a code sign-in
 * or sign-up for this phone: Android may have closed the app while the
 * reader was in their email app, and asking again would send a second code
 * and make the one they have useless. `null` opens on the email step.
 */
export function resumeCodeStage(
  signUp: SignUpSnapshot,
  signIn: SignInSnapshot,
): { email: string; isNewAccount: boolean } | null {
  const up = signUpStep(signUp).kind;
  if (signUp.emailAddress && (up === "check_code" || up === "finish_account")) {
    return { email: signUp.emailAddress, isNewAccount: true };
  }
  if (
    signIn.identifier?.includes("@") &&
    signIn.firstFactorStrategy === "email_code" &&
    signInStep(signIn).kind === "check_code"
  ) {
    return { email: signIn.identifier, isNewAccount: false };
  }
  return null;
}

/** How long "Send a new code" rests after a code is sent, in seconds. */
export const RESEND_WAIT_S = 30;
