import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import Svg, { Circle, Path } from "react-native-svg";
import { useAuth } from "@clerk/expo";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing } from "@/theme/tokens";
import { isClerkConfigured } from "@/constants/config";
import { Avatar } from "@/components/chautari/Avatar";
import { ErrorState } from "@/components/ErrorState";
import { useMyProfile } from "@/features/profile/useMyProfile";
import { useFollowStatus } from "@/features/profile/useFollow";
import { usePushNudge } from "@/features/pushNudge/context";
import { PersonIcon } from "@/components/PersonIcon";
import { useTabReselectTop } from "@/lib/navigation/useTabReselectTop";
import { useGiftsEnabled } from "@/features/wallet/useWallet";
import { CoinWallet } from "@/components/chautari/CoinWallet";
import { useMyRecordings } from "@/features/recordings/useRecordings";
import { expiresSoon } from "@/features/recordings/format";

/**
 * The You tab: the reader's own profile, with Settings behind the ⚙.
 *
 * Replaces the Settings tab (vault `Work plan and lanes.md`, "Navigation and
 * profile"). Signed in: the profile header (photo, name, @username, bio,
 * followers) and Edit profile. Signed out: an invitation to sign in. Settings
 * is a pushed screen (`app/settings.tsx`) so it never mixes with the
 * profile's own content as that grows (posts, recordings, saved stories).
 *
 * Clerk's hooks throw outside <ClerkProvider>, so builds without Clerk get
 * the signed-out page from a component that never calls them.
 */
export default function YouScreen() {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const trackOffset = useTabReselectTop("/you", () =>
    scrollRef.current?.scrollTo({ y: 0, animated: true }),
  );
  return (
    <YouFrame>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.content}
        onScroll={trackOffset}
        scrollEventThrottle={80}
      >
        {isClerkConfigured ? <YouActive /> : <SignedOut />}
      </ScrollView>
    </YouFrame>
  );
}

/** Top bar: the page's name and the way into Settings. */
function YouFrame({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { palette } = useTheme();
  const { showSettingsDot } = usePushNudge();
  return (
    <View style={[styles.screen, { backgroundColor: palette.paper }]}>
      <View style={[styles.topBar, { borderBottomColor: palette.rule }]}>
        <Text style={[styles.topTitle, { color: palette.ink }]}>You</Text>
        <Pressable
          onPress={() => router.push("/settings")}
          hitSlop={10}
          style={styles.gearBtn}
          accessibilityRole="button"
          accessibilityLabel={showSettingsDot ? "Settings, alerts are off" : "Settings"}
        >
          <GearIcon color={palette.ink} />
          {showSettingsDot ? (
            <View style={[styles.dot, { backgroundColor: palette.red }]} />
          ) : null}
        </Pressable>
      </View>
      {children}
    </View>
  );
}

function YouActive() {
  const router = useRouter();
  const { palette } = useTheme();
  const { isLoaded } = useAuth();
  const { profile, isSignedIn, isLoading, isError, needsCompletion, refetch } = useMyProfile();
  const status = useFollowStatus(profile?.username ?? "");
  const giftsEnabled = useGiftsEnabled();

  // Until Clerk has read the saved session, never show the signed-out page.
  if (!isLoaded || isLoading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={palette.ink} />
      </View>
    );
  }
  if (!isSignedIn) return <SignedOut />;
  if (isError) {
    return (
      <ErrorState
        title="Connection issue"
        message="Your profile couldn't be loaded. Check your connection and try again."
        onRetry={() => void refetch()}
      />
    );
  }
  if (needsCompletion || !profile) {
    return (
      <Invitation
        title="Finish setting up your profile"
        body="Choose a name and username so people know who you are in Chautari."
        action="Set up profile"
        onPress={() => router.push("/profile/complete")}
      />
    );
  }

  const followers = status.data?.follower_count;
  return (
    <View>
      <View style={styles.header}>
        <Avatar name={profile.display_name} imageUrl={profile.avatar_url} size="xl" />
        <Text style={[styles.name, { color: palette.ink }]}>{profile.display_name}</Text>
        <Text style={[styles.handle, { color: palette.quiet }]}>@{profile.username}</Text>
        {profile.bio ? (
          <Text style={[styles.bio, { color: palette.ink2 }]}>{profile.bio}</Text>
        ) : null}
        <Text style={[styles.stats, { color: palette.quiet }]}>
          <Text style={[styles.statValue, { color: palette.ink }]}>
            {followers ?? "–"}
          </Text>
          {followers === 1 ? " follower" : " followers"}
        </Text>
      </View>
      <Pressable
        onPress={() => router.push("/profile")}
        style={({ pressed }) => [
          styles.outlineBtn,
          { borderColor: palette.ink },
          pressed && styles.pressed,
        ]}
        accessibilityRole="button"
      >
        <Text style={[styles.outlineText, { color: palette.ink }]}>Edit profile</Text>
      </Pressable>
      {/* Coins for gifts in rooms: the balance and the shop, while coins are on. */}
      {giftsEnabled ? (
        <View style={[styles.coinStrip, { borderBottomColor: palette.rule }]}>
          <CoinWallet />
        </View>
      ) : null}
      <RecordingsRow first={!giftsEnabled} />
    </View>
  );
}

/**
 * The way into Your recordings, once the reader has one (a host who never
 * recorded a room has nothing to open). A red dot when one is about to be
 * deleted, as the expiry pushes warn.
 */
function RecordingsRow({ first }: { first: boolean }) {
  const router = useRouter();
  const { palette } = useTheme();
  const { data } = useMyRecordings();
  const [now] = useState(() => Date.now());
  if (!data || data.length === 0) return null;

  const kept = data.filter((r) => !r.deleted);
  const soon = kept.filter((r) => expiresSoon(r.expiresAt, now)).length;
  const summary =
    soon > 0
      ? `${soon} to be deleted soon`
      : kept.length === 1
        ? "1 recording"
        : `${kept.length} recordings`;

  return (
    <Pressable
      onPress={() => router.push("/recordings")}
      accessibilityRole="button"
      accessibilityLabel={`Your recordings, ${summary}`}
      style={({ pressed }) => [
        styles.linkRow,
        { borderBottomColor: palette.rule, borderTopColor: palette.rule },
        // With no coin strip above, it starts a section of its own.
        first && styles.linkFirst,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.linkText}>
        <Text style={[styles.linkTitle, { color: palette.ink }]}>Your recordings</Text>
        <Text style={[styles.linkDetail, { color: soon > 0 ? palette.red : palette.quiet }]}>
          {summary}
        </Text>
      </View>
      {soon > 0 ? <View style={[styles.linkDot, { backgroundColor: palette.red }]} /> : null}
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
        <Path
          d="M9 6l6 6-6 6"
          stroke={palette.quiet}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

function SignedOut() {
  const router = useRouter();
  return (
    <Invitation
      title="Sign in to join the conversation"
      body="Reading is free. An account lets you follow people, host and speak in Chautari rooms, and post."
      action="Sign in"
      onPress={() => router.push("/sign-in")}
      hideAction={!isClerkConfigured}
    />
  );
}

function Invitation({
  title,
  body,
  action,
  onPress,
  hideAction,
}: {
  title: string;
  body: string;
  action: string;
  onPress: () => void;
  hideAction?: boolean;
}) {
  const { palette } = useTheme();
  return (
    <View style={styles.header}>
      <View style={[styles.placeholder, { borderColor: palette.rule }]}>
        <PersonIcon color={palette.quiet} />
      </View>
      <Text style={[styles.inviteTitle, { color: palette.ink }]}>{title}</Text>
      <Text style={[styles.bio, { color: palette.quiet }]}>{body}</Text>
      {hideAction ? null : (
        <Pressable
          onPress={onPress}
          style={({ pressed }) => [
            styles.solidBtn,
            { backgroundColor: palette.ink },
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
        >
          <Text style={[styles.solidText, { color: palette.paper }]}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

function GearIcon({ color }: { color: string }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={3} stroke={color} strokeWidth={1.7} />
      <Path
        d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"
        stroke={color}
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.gutter,
    // Same height as the masthead row on the other tabs (AppHeader); the
    // root layout already keeps clear of the status bar.
    height: 56,
    borderBottomWidth: 1,
  },
  topTitle: { fontFamily: fontFamilies.serifMedium, fontSize: 22 },
  gearBtn: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  dot: { position: "absolute", top: 6, right: 5, width: 8, height: 8, borderRadius: 4 },
  content: { paddingHorizontal: spacing.gutter, paddingBottom: 48 },
  loading: { marginTop: 80, alignItems: "center" },
  header: { alignItems: "center", marginTop: 28 },
  name: { fontFamily: fontFamilies.serifMedium, fontSize: 26, marginTop: 14, textAlign: "center" },
  handle: { fontFamily: fontFamilies.sansRegular, fontSize: 14, marginTop: 2 },
  bio: {
    fontFamily: fontFamilies.serifRegular,
    fontSize: 15.5,
    lineHeight: 23,
    marginTop: 12,
    textAlign: "center",
    maxWidth: 360,
  },
  stats: { fontFamily: fontFamilies.sansRegular, fontSize: 14, marginTop: 14 },
  statValue: { fontFamily: fontFamilies.sansMedium, fontVariant: ["tabular-nums"] },
  coinStrip: { marginTop: 14, paddingBottom: 12, borderBottomWidth: 1 },
  linkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  linkFirst: { marginTop: 20, borderTopWidth: 1 },
  linkText: { flex: 1, minWidth: 0 },
  linkTitle: { fontFamily: fontFamilies.serifMedium, fontSize: 17 },
  linkDetail: { fontFamily: fontFamilies.sansRegular, fontSize: 12, marginTop: 2 },
  linkDot: { width: 8, height: 8, borderRadius: 4 },
  outlineBtn: { marginTop: 22, borderWidth: 1, paddingVertical: 12, alignItems: "center" },
  outlineText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 12,
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  placeholder: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  inviteTitle: {
    fontFamily: fontFamilies.serifMedium,
    fontSize: 22,
    marginTop: 16,
    textAlign: "center",
  },
  solidBtn: {
    marginTop: 22,
    paddingVertical: 13,
    alignSelf: "stretch",
    alignItems: "center",
  },
  solidText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 12,
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  pressed: { opacity: 0.75 },
});
