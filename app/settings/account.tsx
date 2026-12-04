import React, { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth, useUser } from "@clerk/expo";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies } from "@/theme/tokens";
import { isClerkConfigured } from "@/constants/config";
import { useMyProfile } from "@/features/profile/useMyProfile";
import { releasePushToken } from "@/features/profile/PushAccountLink";
import { canReachSite } from "@/lib/api/reachability";
import { SettingsFrame } from "@/features/settings/SettingsFrame";
import { ConfirmSheet, type ConfirmRequest } from "@/components/ConfirmSheet";
import { ErrorMessage } from "@/components/ErrorMessage";
import { EmptyState } from "@/components/EmptyState";

/**
 * Settings → Account: which account this phone is signed in with (sign-in
 * email, username) and deleting it. Name, bio and picture are in Edit
 * profile; signing out is the last row of Settings.
 */
export default function AccountSettingsScreen() {
  return (
    <SettingsFrame title="Account">
      {isClerkConfigured ? <AccountActive /> : <NoAccount />}
    </SettingsFrame>
  );
}

function NoAccount() {
  const router = useRouter();
  return (
    <EmptyState
      kicker="Your account"
      title="You are not signed in"
      description="Reading needs no account."
      actionLabel={isClerkConfigured ? "Sign in" : undefined}
      onAction={isClerkConfigured ? () => router.push("/sign-in") : undefined}
    />
  );
}

function AccountActive() {
  const router = useRouter();
  const { palette } = useTheme();
  const { isLoaded, isSignedIn, signOut, getToken } = useAuth();
  const { user } = useUser();
  const { profile } = useMyProfile();
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  /* Clerk reports "signed out" a moment before we leave: spin, don't flash. */
  const [leaving, setLeaving] = useState(false);

  /**
   * Delete the account, which App Store guideline 5.1.1(v) requires of any app
   * that lets people create one. `user.delete()` is Clerk's own deletion; it
   * needs "Allow users to delete their accounts" left on in the Clerk dashboard.
   */
  const confirmDelete = useCallback(() => {
    if (!user) return;
    setConfirm({
      title: "Delete your account?",
      message:
        "This permanently deletes your Inner Circle Nepal account, here and on icn.news. You can still read everything without one.",
      cancelLabel: "Keep my account",
      confirmLabel: "Delete account",
      destructive: true,
      onConfirm: async () => {
        setError(null);
        setLeaving(true);
        setConfirm(null);
        // Never half-done offline: the phone would stay linked to the alerts.
        if (!(await canReachSite())) {
          setLeaving(false);
          setError("Can't connect. Deleting your account needs the internet. Try again when you're online.");
          return;
        }
        return releasePushToken(getToken)
          .then(() => user.delete())
          .then(() => signOut())
          .then(
            () => router.replace("/you"),
            (e: unknown) => {
              setLeaving(false);
              const errs = (e as { errors?: { longMessage?: string; message?: string }[] })?.errors;
              setError(
                errs?.[0]?.longMessage ||
                  errs?.[0]?.message ||
                  "Could not delete your account. Please try again or email newsroom@icn.news.",
              );
            },
          );
      },
    });
  }, [user, signOut, getToken, router]);

  if (!isLoaded || leaving) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={palette.ink} />
      </View>
    );
  }
  if (!isSignedIn || !user) return <NoAccount />;

  const email = user.primaryEmailAddress?.emailAddress ?? null;

  return (
    <View>
      <Field
        label="Sign-in email"
        value={email ?? "No email address"}
        note={email ? "Verified" : undefined}
        hint="The address this account signs in with. Changing it needs a new verification, so it isn't edited here."
      />
      {profile ? (
        <Field
          label="Username"
          value={`@${profile.username}`}
          hint="Your public @handle and profile link. It can't be changed."
        />
      ) : null}

      {error ? <ErrorMessage message={error} onDismiss={() => setError(null)} style={styles.error} /> : null}

      <Pressable
        onPress={confirmDelete}
        accessibilityRole="button"
        accessibilityLabel="Delete your account permanently"
        style={({ pressed }) => [styles.deleteRow, { borderColor: palette.rule }, pressed && styles.pressed]}
      >
        <Text style={[styles.deleteText, { color: palette.red }]}>Delete account</Text>
      </Pressable>
      <Text style={[styles.hint, { color: palette.quiet }]}>
        Reading Inner Circle Nepal never needs an account. Your saved stories stay on this phone.
      </Text>

      <ConfirmSheet request={confirm} onClose={() => setConfirm(null)} />
    </View>
  );
}

function Field({ label, value, note, hint }: { label: string; value: string; note?: string; hint: string }) {
  const { palette } = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: palette.quiet }]}>{label}</Text>
      <View style={[styles.valueBox, { borderColor: palette.rule }]}>
        <Text style={[styles.value, { color: palette.ink2 }]} numberOfLines={1}>
          {value}
        </Text>
        {note ? <Text style={[styles.note, { color: palette.quiet }]}>{note}</Text> : null}
      </View>
      <Text style={[styles.hint, { color: palette.quiet }]}>{hint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: 60, alignItems: "center" },
  field: { marginTop: 22 },
  label: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 11,
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  valueBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginTop: 8,
  },
  value: { flex: 1, fontFamily: fontFamilies.sansRegular, fontSize: 15 },
  note: { fontFamily: fontFamilies.sansMedium, fontSize: 11, letterSpacing: 1, textTransform: "uppercase" },
  hint: { fontFamily: fontFamilies.sansRegular, fontSize: 12.5, lineHeight: 18, marginTop: 8 },
  error: { marginTop: 18 },
  deleteRow: { marginTop: 36, borderWidth: 1, paddingVertical: 13, alignItems: "center" },
  deleteText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 12,
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  pressed: { opacity: 0.75 },
});
