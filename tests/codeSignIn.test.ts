import { describe, expect, it } from "vitest";

import {
  resumeCodeStage,
  signInStep,
  signUpStep,
  type SignInSnapshot,
  type SignUpSnapshot,
} from "@/lib/auth/codeSignIn";

/**
 * The sign-in screen asks Clerk where a code attempt stands before trying a
 * code again: a code Clerk accepted whose answer was lost (the connection
 * dropped) is used up, and sending it again left readers stuck with a correct
 * code ("invalid code").
 */

const up = (over: Partial<SignUpSnapshot> = {}): SignUpSnapshot => ({
  id: "sua_1",
  status: "missing_requirements",
  emailAddress: "new@reader.test",
  emailStatus: "unverified",
  createdSessionId: null,
  ...over,
});

const signIn = (over: Partial<SignInSnapshot> = {}): SignInSnapshot => ({
  id: "sia_1",
  status: "needs_first_factor",
  identifier: "old@reader.test",
  firstFactorStrategy: "email_code",
  firstFactorStatus: "unverified",
  createdSessionId: null,
  ...over,
});

const none: SignInSnapshot = {
  id: null,
  status: null,
  identifier: null,
  firstFactorStrategy: null,
  firstFactorStatus: null,
  createdSessionId: null,
};
const noSignUp: SignUpSnapshot = {
  id: null,
  status: null,
  emailAddress: null,
  emailStatus: null,
  createdSessionId: null,
};

describe("signUpStep", () => {
  it("checks the code while the email is unverified", () => {
    expect(signUpStep(up())).toEqual({ kind: "check_code" });
  });

  it("finishes the account when the code was accepted but the answer was lost", () => {
    expect(signUpStep(up({ emailStatus: "verified" }))).toEqual({ kind: "finish_account" });
  });

  it("signs in with the session Clerk already made", () => {
    expect(
      signUpStep(up({ status: "complete", emailStatus: "verified", createdSessionId: "sess_1" })),
    ).toEqual({ kind: "activate", sessionId: "sess_1" });
  });

  it("asks for a new code when this one has expired or been tried too often", () => {
    expect(signUpStep(up({ emailStatus: "expired" }))).toEqual({ kind: "new_code" });
    expect(signUpStep(up({ emailStatus: "failed" }))).toEqual({ kind: "new_code" });
  });

  it("asks for a new code when the attempt is gone", () => {
    expect(signUpStep(up({ status: "abandoned" }))).toEqual({ kind: "new_code" });
    expect(signUpStep(noSignUp)).toEqual({ kind: "new_code" });
    expect(signUpStep(up({ status: "complete", createdSessionId: null }))).toEqual({ kind: "new_code" });
  });
});

describe("signInStep", () => {
  it("checks the code while it waits", () => {
    expect(signInStep(signIn())).toEqual({ kind: "check_code" });
  });

  it("signs in with the session Clerk already made", () => {
    expect(signInStep(signIn({ status: "complete", createdSessionId: "sess_2" }))).toEqual({
      kind: "activate",
      sessionId: "sess_2",
    });
  });

  it("asks for a new code when this one is spent or the attempt is gone", () => {
    expect(signInStep(signIn({ firstFactorStatus: "expired" }))).toEqual({ kind: "new_code" });
    expect(signInStep(signIn({ firstFactorStatus: "failed" }))).toEqual({ kind: "new_code" });
    expect(signInStep(signIn({ status: "needs_identifier" }))).toEqual({ kind: "new_code" });
    expect(signInStep(none)).toEqual({ kind: "new_code" });
  });

  it("never calls a step Clerk wants beyond the code a wrong code", () => {
    for (const status of ["needs_second_factor", "needs_client_trust", "needs_protect_check", "needs_new_password"]) {
      expect(signInStep(signIn({ status }))).toEqual({ kind: "stuck", status });
    }
  });
});

describe("resumeCodeStage", () => {
  it("reopens on the code for a sign-up still waiting for it", () => {
    expect(resumeCodeStage(up(), none)).toEqual({ email: "new@reader.test", isNewAccount: true });
  });

  it("reopens on the code for a verified sign-up that never finished", () => {
    expect(resumeCodeStage(up({ emailStatus: "verified" }), none)).toEqual({
      email: "new@reader.test",
      isNewAccount: true,
    });
  });

  it("reopens on the code for an email-code sign-in still waiting for it", () => {
    expect(resumeCodeStage(noSignUp, signIn())).toEqual({ email: "old@reader.test", isNewAccount: false });
  });

  it("opens on the email step otherwise", () => {
    expect(resumeCodeStage(noSignUp, none)).toBeNull();
    expect(resumeCodeStage(up({ emailStatus: "expired" }), none)).toBeNull();
    expect(resumeCodeStage(noSignUp, signIn({ firstFactorStatus: "failed" }))).toBeNull();
    expect(resumeCodeStage(noSignUp, signIn({ firstFactorStrategy: "password" }))).toBeNull();
    expect(resumeCodeStage(noSignUp, signIn({ identifier: "username_only" }))).toBeNull();
  });
});
