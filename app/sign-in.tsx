import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Redirect, useRouter } from "expo-router";
import { useAuth, useClerk } from "@clerk/expo";
import type { SignInResource, SignUpResource } from "@clerk/expo/types";
import Svg, { Path } from "react-native-svg";
import * as Crypto from "expo-crypto";

import { isClerkConfigured } from "@/constants/config";
import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing } from "@/theme/tokens";
import { ErrorState } from "@/components/ErrorState";
import { useQueryClient } from "@tanstack/react-query";
import { getMyProfile } from "@/lib/api/readerProfile";
import { myProfileKey } from "@/features/profile/useMyProfile";
import { ErrorMessage } from "@/components/ErrorMessage";
import { isClerkUnreachable } from "@/lib/auth/offline";
import { useToast } from "@/components/Toast";
import {
  RESEND_WAIT_S,
  resumeCodeStage,
  signInStep,
  signUpStep,
  type CodeStep,
  type SignInSnapshot,
  type SignUpSnapshot,
} from "@/lib/auth/codeSignIn";

/**
 * Reader sign-in, for Chautari.
 *
 * Email and a one-time code — no password to forget and none to store. The
 * same Clerk application the website uses, so an account made on icn.news
 * works here and vice versa; this screen creates no second identity.
 *
 * Styled as part of the paper rather than as a dropped-in auth widget, the
 * same decision `clerkAppearance` makes on the website.
 */
/**
 * Outer guard: `useAuth` / `useSignIn` / `useSignUp` throw outside
 * <ClerkProvider>, which is mounted only when `isClerkConfigured`. In an
 * unconfigured build this route should not be reachable through the UI,
 * but a stray deep link or notification tap could land here — show a plain
 * fallback instead of crashing.
 */
export default function SignInScreen() {
  if (!isClerkConfigured) {
    return <SignInUnavailable />;
  }
  return <SignInScreenActive />;
}

function SignInUnavailable() {
  const router = useRouter();
  const { palette } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: palette.paper }}>
      <ErrorState
        title="Sign-in unavailable"
        message="This build has no account system configured."
        onRetry={() =>
          router.canGoBack() ? router.back() : router.replace("/")
        }
      />
    </View>
  );
}

function SignInScreenActive() {
  const router = useRouter();
  const { palette } = useTheme();
  const { isSignedIn, getToken, isLoaded } = useAuth();
  const clerk = useClerk();
  const toast = useToast();
  const queryClient = useQueryClient();

  /*
   * Clerk keeps a code sign-in or sign-up on this phone across restarts.
   * Android may close the app while the reader is in their email app: open
   * on the code again rather than send a second one, which would make the
   * code they are holding useless.
   */
  const [resumed] = useState(() =>
    clerk.client ? resumeCodeStage(signUpSnapshot(clerk.client.signUp), signInSnapshot(clerk.client.signIn)) : null,
  );
  const [email, setEmail] = useState(resumed?.email ?? "");
  const [code, setCode] = useState("");
  const [stage, setStage] = useState<"email" | "code">(resumed ? "code" : "email");
  /* Clerk needs to know whether to complete a sign-in or a sign-up. */
  const [isNewAccount, setIsNewAccount] = useState(resumed?.isNewAccount ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /* The error is one a new code fixes: it offers to send one. */
  const [needsNewCode, setNeedsNewCode] = useState(false);
  /* Seconds until "Send a new code" can be pressed again. */
  const [resendIn, setResendIn] = useState(0);
  /* The sign-in or sign-up the code belongs to, as Clerk returned it. */
  const pending = useRef<SignInResource | SignUpResource | null>(null);
  /*
   * Set when a check failed. Clerk may have accepted the code even so (the
   * answer was lost), so the next try asks Clerk where things stand first.
   */
  const askFirst = useRef(false);
  /*
   * Set once a code is accepted: from here on Clerk says "signed in" while we
   * still ask the server about the profile, and the screen keeps its spinner
   * until `afterSignIn` moves on.
   */
  const [finishing, setFinishing] = useState(false);

  const ready = isLoaded;

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const back = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/chautari");
  };

  /**
   * Called after Clerk confirms a session is active. If the reader has no
   * `reader_profiles` row yet (brand-new sign-up, or an existing account
   * that pre-dates the profile system), route them to the mandatory
   * completion gate instead of back into the app. Everyone else goes
   * wherever they came from.
   *
   * The answer seeds the cache under this account's key, so the layout's
   * `useMyProfile` and the next screen read it without a second request.
   */
  const afterSignIn = async () => {
    try {
      // Always the server's answer for the account that just signed in, never
      // a cached one (see `myProfileKey`).
      const profile = await getMyProfile(getToken);
      if (profile) queryClient.setQueryData(myProfileKey(profile.clerk_user_id), profile);
      if (!profile) {
        router.replace("/profile/complete");
        return;
      }
    } catch {
      // Treat a transient profile-fetch failure as "let the layout gate
      // decide later": go back and let that pass through if the user
      // already has a profile, or redirect to completion if not.
    }
    back();
  };

  /**
   * Starts a code sign-in, clearing a session left behind on this phone first
   * if Clerk says there is one.
   *
   * A sign-out that never reached Clerk (the phone was offline) leaves the
   * app signed out while Clerk still holds the session for this install, and
   * every new sign-in is refused with `session_exists` ("You're already
   * signed in"). This screen only shows while the app is signed out, so that
   * session is stale: end it and start again, rather than strand the reader.
   *
   * Goes through `clerk.client` rather than the hook's `signIn`, because
   * signing out replaces the client and the hook's copy would be the old one.
   */
  const startSignIn = async (address: string): Promise<SignInResource> => {
    try {
      return await clerk.client!.signIn.create({ identifier: address, strategy: "email_code" });
    } catch (e) {
      if (!isSessionExists(e)) throw e;
      await clerk.signOut();
      return await clerk.client!.signIn.create({ identifier: address, strategy: "email_code" });
    }
  };

  /**
   * Clerk reports an unknown address as a sign-in failure, so a first-time
   * reader is moved to sign-up rather than shown an error they cannot act on.
   * Only that failure: any other (too many codes asked for, the network, a
   * sign-in already under way) is shown as it is. Falling through to sign-up
   * on those told existing readers their own address was "taken".
   *
   * Every send starts a new attempt, and Clerk's newest code is the only one
   * that works. Returns whether a code went out.
   */
  const sendCode = async (): Promise<boolean> => {
    const address = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) {
      setError("Enter a valid email address.");
      return false;
    }
    setBusy(true);
    setError(null);
    setNeedsNewCode(false);

    const sent = (attempt: SignInResource | SignUpResource, newAccount: boolean) => {
      pending.current = attempt;
      askFirst.current = false;
      setIsNewAccount(newAccount);
      setCode("");
      setResendIn(RESEND_WAIT_S);
      setStage("code");
      return true;
    };

    try {
      return sent(await startSignIn(address), false);
    } catch (signInError) {
      if (!isUnknownAddress(signInError)) {
        setError(readableClerkError(signInError, "We could not send a code to that address."));
        return false;
      }
      try {
        const signUpNow = await clerk.client!.signUp.create({ emailAddress: address });
        await signUpNow.prepareEmailAddressVerification({ strategy: "email_code" });
        return sent(signUpNow, true);
      } catch (e) {
        setError(readableClerkError(e, "We could not send a code to that address."));
        return false;
      }
    } finally {
      setBusy(false);
    }
  };

  const resendCode = async () => {
    if (await sendCode()) {
      toast.show({ message: "New code sent. Use the newest email.", icon: "check" });
    }
  };

  /**
   * Ask Clerk again where an attempt stands. `null` when Clerk no longer has
   * it (expired, finished elsewhere): only a new code helps then. A failed
   * connection is thrown, to be shown as one.
   */
  async function reloaded<T extends SignInResource | SignUpResource>(attempt: T): Promise<T | null> {
    try {
      return (await attempt.reload()) as T;
    } catch (e) {
      if (isClerkUnreachable(e)) throw e;
      return null;
    }
  }

  /**
   * Send the code, unless Clerk says it was already dealt with. When Clerk
   * refuses it, ask where things stand before calling it wrong: an accepted
   * code whose answer was lost, or one tried too often, is not a typo.
   */
  async function attemptCode<T extends SignInResource | SignUpResource>(
    attempt: T,
    run: () => Promise<T>,
    stepOf: (a: T) => CodeStep,
  ): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if (isClerkUnreachable(e)) throw e;
      const fresh = await reloaded(attempt).catch(() => null);
      if (!fresh || stepOf(fresh).kind === "check_code") throw e;
      return fresh;
    }
  }

  /** Carry a new account on from wherever it stands. */
  const checkSignUpCode = async (entered: string): Promise<CodeStep> => {
    let attempt: SignUpResource | null = (pending.current as SignUpResource | null) ?? clerk.client!.signUp;
    if (askFirst.current) attempt = await reloaded(attempt);
    if (!attempt) return { kind: "new_code" };
    const stepOf = (a: SignUpResource) => signUpStep(signUpSnapshot(a));
    if (stepOf(attempt).kind === "check_code") {
      const a = attempt;
      attempt = await attemptCode(a, () => a.attemptEmailAddressVerification({ code: entered }), stepOf);
    }
    if (stepOf(attempt).kind === "finish_account") {
      attempt = await completeSignUpRequirements(attempt, attempt.emailAddress ?? email);
    }
    return stepOf(attempt);
  };

  /** Carry an existing reader's sign-in on from wherever it stands. */
  const checkSignInCode = async (entered: string): Promise<CodeStep> => {
    let attempt: SignInResource | null = (pending.current as SignInResource | null) ?? clerk.client!.signIn;
    if (askFirst.current) attempt = await reloaded(attempt);
    if (!attempt) return { kind: "new_code" };
    const stepOf = (a: SignInResource) => signInStep(signInSnapshot(a));
    if (stepOf(attempt).kind === "check_code") {
      const a = attempt;
      attempt = await attemptCode(a, () => a.attemptFirstFactor({ strategy: "email_code", code: entered }), stepOf);
    }
    return stepOf(attempt);
  };

  const verify = async () => {
    const entered = code.trim();
    if (entered.length < 4) {
      setError("Enter the code from your email.");
      return;
    }
    setBusy(true);
    setError(null);
    setNeedsNewCode(false);

    try {
      const step = isNewAccount ? await checkSignUpCode(entered) : await checkSignInCode(entered);
      // From here Clerk has answered: no need to ask it again before the next try.
      askFirst.current = false;
      switch (step.kind) {
        case "activate":
          setFinishing(true);
          await clerk.setActive({ session: step.sessionId });
          await afterSignIn();
          return;
        case "new_code":
          setNeedsNewCode(true);
          setError("This code can no longer be used. Send yourself a new one.");
          return;
        case "finish_account":
          setError(
            "Your email is verified, but the account could not be finished here. Please create it at icn.news, then sign in with this address.",
          );
          return;
        case "stuck":
          setError(
            "Your account needs a step this app can't do yet. Please sign in at icn.news, or write to newsroom@icn.news.",
          );
          return;
        case "check_code":
          setError("That code did not work. Please try again.");
          return;
      }
    } catch (e) {
      askFirst.current = true;
      setFinishing(false);
      setError(readableClerkError(e, "That code did not work."));
    } finally {
      setBusy(false);
    }
  };

  if (!isClerkConfigured) {
    return (
      <View style={[styles.screen, { backgroundColor: palette.paper }]}>
        <ErrorState
          title="Accounts are unavailable"
          message="This build has no account system configured."
        />
      </View>
    );
  }

  // Opened while already signed in (not mid sign-in): nothing to do here.
  if (isSignedIn && !finishing) return <Redirect href="/chautari" />;

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: palette.paper }]}
      behavior="padding"
    >
      <View style={[styles.topBar, { borderBottomColor: palette.rule }]}>
        <Pressable onPress={back} hitSlop={12} accessibilityRole="button" accessibilityLabel="Go back" style={styles.backBtn}>
          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
            <Path d="M19 12H5M11 6l-6 6 6 6" stroke={palette.ink} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
          <Text style={[styles.backLabel, { color: palette.ink }]}>Back</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={[styles.kicker, { color: palette.quiet }]}>Reader account</Text>
        <Text style={[styles.title, { color: palette.ink }]}>
          {stage === "email" ? "Sign in to Inner Circle Nepal" : "Check your email"}
        </Text>
        <Text style={[styles.sub, { color: palette.quiet }]}>
          {stage === "email"
            ? "Reading is free and always will be. An account is only needed to join a Chautari conversation."
            : `We sent a code to ${email.trim().toLowerCase()}.`}
        </Text>

        {stage === "email" ? (
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={palette.quiet}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            inputMode="email"
            editable={!busy}
            onSubmitEditing={() => void sendCode()}
            returnKeyType="send"
            accessibilityLabel="Email address"
            style={[styles.input, { borderColor: palette.rule2, color: palette.ink }]}
          />
        ) : (
          <TextInput
            value={code}
            onChangeText={setCode}
            placeholder="123456"
            placeholderTextColor={palette.quiet}
            keyboardType="number-pad"
            inputMode="numeric"
            autoComplete="one-time-code"
            editable={!busy}
            onSubmitEditing={() => void verify()}
            returnKeyType="go"
            accessibilityLabel="Verification code"
            style={[styles.input, styles.codeInput, { borderColor: palette.rule2, color: palette.ink }]}
          />
        )}

        {error ? (
          <ErrorMessage
            message={error}
            action={needsNewCode && resendIn <= 0 ? { label: "Send a new code", onPress: () => void resendCode() } : undefined}
          />
        ) : null}

        <Pressable
          onPress={() => void (stage === "email" ? sendCode() : verify())}
          disabled={busy || !ready}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy || !ready }}
          style={({ pressed }) => [
            styles.primary,
            { backgroundColor: busy || !ready ? palette.rule2 : palette.ink },
            pressed && styles.pressed,
          ]}
        >
          {busy ? (
            <ActivityIndicator size="small" color={palette.paper} />
          ) : (
            <Text style={[styles.primaryText, { color: palette.paper }]}>
              {stage === "email" ? "Email me a code" : "Sign in"}
            </Text>
          )}
        </Pressable>

        {stage === "code" ? (
          <>
            <Pressable
              onPress={() => void resendCode()}
              disabled={busy || resendIn > 0}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy || resendIn > 0 }}
              style={styles.linkBtn}
            >
              <Text style={[styles.link, { color: palette.quiet }, resendIn > 0 && styles.linkResting]}>
                {resendIn > 0 ? `Send a new code in ${resendIn}s` : "Send a new code"}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setStage("email");
                setCode("");
                setError(null);
                setNeedsNewCode(false);
                pending.current = null;
                askFirst.current = false;
              }}
              style={styles.linkBtn}
            >
              <Text style={[styles.link, { color: palette.quiet }]}>Use a different address</Text>
            </Pressable>
          </>
        ) : null}

        <Text style={[styles.legal, { color: palette.quiet }]}>
          We use your address to sign you in and nothing else. No password is
          stored on this device.
        </Text>

        {/* App Store guideline 1.2: accounts that can post must accept the terms. */}
        <Text style={[styles.legal, { color: palette.quiet, marginTop: 12 }]}>
          By continuing you agree to the{" "}
          <Text
            style={styles.link}
            accessibilityRole="link"
            onPress={() => void Linking.openURL("https://icn.news/terms")}
          >
            Terms of Use
          </Text>
          . Chautari has no tolerance for abusive, hateful or harassing speech: anyone can report
          or block a participant, and the newsroom reviews every report within 24 hours and
          removes offending users.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function signUpSnapshot(s: SignUpResource): SignUpSnapshot {
  return {
    id: s.id ?? null,
    status: s.status,
    emailAddress: s.emailAddress,
    emailStatus: s.verifications?.emailAddress?.status ?? null,
    createdSessionId: s.createdSessionId,
  };
}

function signInSnapshot(s: SignInResource): SignInSnapshot {
  return {
    id: s.id ?? null,
    status: s.status,
    identifier: s.identifier,
    firstFactorStrategy: s.firstFactorVerification?.strategy ?? null,
    firstFactorStatus: s.firstFactorVerification?.status ?? null,
    createdSessionId: s.createdSessionId,
  };
}

/**
 * Fill in what the shared Clerk instance demands beyond a verified email.
 *
 * The website's Clerk application requires a username and a password on
 * sign-up. The app signs people in with emailed codes only, so after the
 * email is verified a new account sits in `missing_requirements` and never
 * completes. The reader is not asked for either: the username is derived
 * from their address (they can change it on icn.news), and the password is
 * long, random and never shown — they keep signing in by email code, and
 * can set one of their own through icn.news if they ever want it.
 */
async function completeSignUpRequirements(signUp: SignUpResource, email: string) {
  const missing = new Set(signUp.missingFields);
  const base =
    email
      .split("@")[0]
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "")
      .slice(0, 20) || "reader";

  let result = signUp;
  for (let attempt = 0; attempt < 3; attempt++) {
    const update: { username?: string; password?: string } = {};
    if (missing.has("username")) update.username = `${base}${randomDigits(4 + attempt)}`;
    if (missing.has("password")) update.password = randomPassword();
    try {
      result = await signUp.update(update);
      return result;
    } catch (e) {
      // A taken username is the only error worth retrying with a new suffix.
      const errs = (e as { errors?: { code?: string }[] })?.errors;
      if (!errs?.some((x) => x.code === "form_identifier_exists")) throw e;
    }
  }
  return result;
}

function randomDigits(n: number): string {
  return Array.from(Crypto.getRandomBytes(n), (b) => String(b % 10)).join("");
}

function randomPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!#%+-=";
  const body = Array.from(Crypto.getRandomBytes(32), (b) => chars[b % chars.length]).join("");
  // One of each class, so any complexity rule on the Clerk side is met.
  return `${body}aZ7#`;
}

/** Clerk's error codes, e.g. `form_identifier_not_found`. */
function clerkErrorCodes(e: unknown): string[] {
  const errs = (e as { errors?: { code?: string }[] })?.errors;
  return (errs ?? []).map((x) => x.code ?? "").filter(Boolean);
}

/** Sign-in failed because no account has this address: offer sign-up. */
function isUnknownAddress(e: unknown): boolean {
  return clerkErrorCodes(e).includes("form_identifier_not_found");
}

/** Clerk still holds a session on this phone that the app no longer shows. */
function isSessionExists(e: unknown): boolean {
  return clerkErrorCodes(e).includes("session_exists");
}

/** Clerk's errors are structured; show the first message, not a stack. */
function readableClerkError(e: unknown, fallback: string): string {
  if (isClerkUnreachable(e)) return "Can't connect. Check your internet and try again.";
  const errs = (e as { errors?: { longMessage?: string; message?: string }[] })?.errors;
  return errs?.[0]?.longMessage || errs?.[0]?.message || fallback;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: {
    height: 48,
    paddingHorizontal: spacing.gutter,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
  },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36 },
  backLabel: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  body: { paddingHorizontal: spacing.gutter, paddingTop: 28, paddingBottom: 40 },
  kicker: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 11,
    letterSpacing: 1.5,
    textTransform: "uppercase",
  },
  title: {
    fontFamily: fontFamilies.serifLight,
    fontSize: 30,
    lineHeight: 35,
    letterSpacing: -0.5,
    marginTop: 8,
  },
  sub: { fontFamily: fontFamilies.serifLight, fontSize: 16, lineHeight: 24, marginTop: 10 },
  input: {
    borderWidth: 1,
    paddingHorizontal: 14,
    minHeight: 48,
    marginTop: 22,
    fontFamily: fontFamilies.sansRegular,
    fontSize: 16,
  },
  codeInput: { letterSpacing: 6, fontSize: 20 },
  primary: {
    marginTop: 18,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 12,
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  linkBtn: { marginTop: 16, minHeight: 32, justifyContent: "center" },
  link: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 12.5,
    textDecorationLine: "underline",
  },
  legal: { fontFamily: fontFamilies.sansRegular, fontSize: 11.5, lineHeight: 17, marginTop: 28 },
  linkResting: { textDecorationLine: "none", opacity: 0.7 },
  pressed: { opacity: 0.8 },
});
