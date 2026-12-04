import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useAuth, useUser } from "@clerk/expo";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies } from "@/theme/tokens";
import { isClerkConfigured } from "@/constants/config";
import { usePushNudge } from "@/features/pushNudge/context";
import { useGiftsEnabled } from "@/features/wallet/useWallet";
import { useSignOut } from "@/features/profile/useSignOut";
import { getBlockedPeople, onBlockedPeopleChange } from "@/lib/storage/chautariBlocks";
import { SettingsFrame } from "@/features/settings/SettingsFrame";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { ErrorMessage } from "@/components/ErrorMessage";

/**
 * Settings, opened from the You tab's ⚙: a menu, one screen per row
 * (vault `Work plan and lanes.md`, "Navigation and profile").
 *
 * Rows that need an account are hidden while signed out, never greyed out.
 * Sign out is the last row, one tap and a confirmation away.
 *
 * Clerk's hooks throw outside <ClerkProvider>, so builds without Clerk get
 * the signed-out menu from a component that never calls them.
 */
export default function SettingsMenuScreen() {
  return (
    <SettingsFrame title="Settings" fallback="/you">
      {isClerkConfigured ? <MenuActive /> : <Menu signedIn={false} />}
    </SettingsFrame>
  );
}

function MenuActive() {
  const { palette } = useTheme();
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={palette.ink} />
      </View>
    );
  }
  return isSignedIn ? <SignedInMenu /> : <Menu signedIn={false} />;
}

function SignedInMenu() {
  const { user } = useUser();
  const signOut = useSignOut();
  const email = user?.primaryEmailAddress?.emailAddress ?? null;
  return (
    <>
      <Menu signedIn email={email} onSignOut={signOut.ask} leaving={signOut.leaving} />
      {signOut.error ? (
        <ErrorMessage message={signOut.error} onDismiss={signOut.clearError} style={styles.error} />
      ) : null}
      <ConfirmSheet request={signOut.confirm} onClose={signOut.closeConfirm} />
    </>
  );
}

function Menu({
  signedIn,
  email,
  onSignOut,
  leaving,
}: {
  signedIn: boolean;
  email?: string | null;
  onSignOut?: () => void;
  leaving?: boolean;
}) {
  const router = useRouter();
  const { palette } = useTheme();
  const { showSettingsDot } = usePushNudge();
  const giftsEnabled = useGiftsEnabled();
  const blocked = useBlockedCount();

  return (
    <View>
      {signedIn ? (
        <Group title="Your activity">
          <Row title="Your rooms" detail="Live and booked rooms you host or moderate" href="/chautari/mine" />
          {giftsEnabled ? (
            <Row title="Earnings" detail="Points from gifts, per room and top supporters" href="/chautari/earn" />
          ) : null}
          <Row
            title="Privacy & safety"
            detail={
              blocked === null
                ? "Blocked people"
                : blocked === 0
                  ? "Blocked people: none"
                  : `Blocked people: ${blocked}`
            }
            href="/blocked"
          />
        </Group>
      ) : null}

      <Group title="App">
        <Row title="Notifications" detail="Breaking news, all news, Chautari, reminders" href="/settings/notifications" dot={showSettingsDot} />
        <Row title="Reading & appearance" detail="Theme, reading language, edition and clocks" href="/settings/reading" />
        <Row title="The briefing" detail="Our weekday email" href="/settings/briefing" />
      </Group>

      <Group title="Inner Circle Nepal">
        <Row title="Contact the newsroom" detail="Tips, corrections and letters" href="/settings/contact" />
        <Row title="About & standards" detail="The masthead, version and cache" href="/settings/about" />
      </Group>

      <Group title="Account">
        {signedIn ? (
          <>
            <Row title="Account" detail={email ?? "Sign-in email, username, delete account"} href="/settings/account" />
            <Pressable
              onPress={onSignOut}
              disabled={leaving}
              accessibilityRole="button"
              accessibilityLabel="Sign out of your account"
              style={({ pressed }) => [styles.row, { borderBottomColor: palette.rule }, pressed && styles.pressed]}
            >
              <Text style={[styles.rowTitle, { color: palette.red }]}>Sign out</Text>
              {leaving ? <ActivityIndicator color={palette.red} /> : null}
            </Pressable>
          </>
        ) : isClerkConfigured ? (
          <Pressable
            onPress={() => router.push("/sign-in")}
            accessibilityRole="button"
            style={({ pressed }) => [styles.row, { borderBottomColor: palette.rule }, pressed && styles.pressed]}
          >
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: palette.ink }]}>Sign in</Text>
              <Text style={[styles.rowDetail, { color: palette.quiet }]}>
                Reading is free. An account is for Chautari and following people.
              </Text>
            </View>
            <Text style={[styles.chevron, { color: palette.quiet }]}>›</Text>
          </Pressable>
        ) : null}
      </Group>
    </View>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const { palette } = useTheme();
  return (
    <View style={styles.group}>
      <Text style={[styles.groupTitle, { color: palette.quiet }]} accessibilityRole="header">
        {title}
      </Text>
      <View style={[styles.groupBody, { borderTopColor: palette.rule }]}>{children}</View>
    </View>
  );
}

function Row({
  title,
  detail,
  href,
  dot,
}: {
  title: string;
  detail?: string;
  href: Href;
  dot?: boolean;
}) {
  const router = useRouter();
  const { palette } = useTheme();
  return (
    <Pressable
      onPress={() => router.push(href)}
      accessibilityRole="button"
      accessibilityLabel={dot ? `${title}, alerts are off` : title}
      style={({ pressed }) => [styles.row, { borderBottomColor: palette.rule }, pressed && styles.pressed]}
    >
      <View style={styles.rowText}>
        <View style={styles.titleLine}>
          <Text style={[styles.rowTitle, { color: palette.ink }]}>{title}</Text>
          {dot ? <View style={[styles.dot, { backgroundColor: palette.red }]} /> : null}
        </View>
        {detail ? (
          <Text style={[styles.rowDetail, { color: palette.quiet }]} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
      <Text style={[styles.chevron, { color: palette.quiet }]}>›</Text>
    </Pressable>
  );
}

/** How many people are blocked; blocks live on the phone and change in rooms. */
function useBlockedCount(): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    void getBlockedPeople().then((people) => {
      if (alive) setCount(people.length);
    });
    const off = onBlockedPeopleChange((people) => setCount(people.length));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return count;
}

const styles = StyleSheet.create({
  loading: { marginTop: 60, alignItems: "center" },
  group: { marginTop: 22 },
  groupTitle: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 11,
    letterSpacing: 1.4,
    textTransform: "uppercase",
    marginBottom: 6,
  },
  groupBody: { borderTopWidth: 1 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    minHeight: 56,
  },
  rowText: { flex: 1, minWidth: 0 },
  titleLine: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowTitle: { fontFamily: fontFamilies.serifMedium, fontSize: 17, flexShrink: 1 },
  rowDetail: { fontFamily: fontFamilies.sansRegular, fontSize: 12.5, marginTop: 2 },
  chevron: { fontFamily: fontFamilies.serifRegular, fontSize: 22 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pressed: { opacity: 0.75 },
  error: { marginTop: 16 },
});
