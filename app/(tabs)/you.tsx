import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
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
import { flattenPosts, useProfilePosts } from "@/features/posts/usePosts";
import { PostCard } from "@/components/posts/PostCard";
import { RecordingRow } from "@/components/recordings/RecordingRow";
import { SavedSection } from "@/components/SavedSection";

/**
 * The You tab: the reader's own profile, with Settings behind the ⚙.
 *
 * Replaces the Settings tab (vault `Work plan and lanes.md`, "Navigation and
 * profile"). Signed in: the profile header (photo, name, @username, bio,
 * followers) and Edit profile. Signed out: an invitation to sign in. Settings
 * is a pushed screen (`app/settings.tsx`) so it never mixes with the
 * profile's own content: under the header, Posts | Recordings | Saved
 * (2026-12-21, when Saved left the bottom bar for Following). Saved lives on
 * the phone, so signed-out readers still get it under the invitation.
 * `/you?section=saved` opens on Saved (the old `/bookmarks` redirects there).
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
        {isClerkConfigured ? <YouActive /> : <SignedOut withSaved />}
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
  if (!isSignedIn) return <SignedOut withSaved />;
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
  const following = status.data?.following_count;
  return (
    <View>
      <View style={styles.header}>
        <Avatar name={profile.display_name} imageUrl={profile.avatar_url} size="xl" />
        <Text style={[styles.name, { color: palette.ink }]}>{profile.display_name}</Text>
        <Text style={[styles.handle, { color: palette.quiet }]}>@{profile.username}</Text>
        {profile.bio ? (
          <Text style={[styles.bio, { color: palette.ink2 }]}>{profile.bio}</Text>
        ) : null}
        {/* Only you see who is in these lists (decided 2026-12-18): they open from here. */}
        <View style={styles.statsRow}>
          <Pressable
            onPress={() => router.push({ pathname: "/follows", params: { list: "followers" } })}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`${followers ?? 0} ${followers === 1 ? "follower" : "followers"}. See who`}
          >
            <Text style={[styles.stats, { color: palette.quiet }]}>
              <Text style={[styles.statValue, { color: palette.ink }]}>{followers ?? "–"}</Text>
              {followers === 1 ? " follower" : " followers"}
            </Text>
          </Pressable>
          {following !== undefined ? (
            <>
              <Text style={[styles.stats, { color: palette.quiet }]}>·</Text>
              <Pressable
                onPress={() => router.push({ pathname: "/follows", params: { list: "following" } })}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`${following} following. See who`}
              >
                <Text style={[styles.stats, { color: palette.quiet }]}>
                  <Text style={[styles.statValue, { color: palette.ink }]}>{following}</Text> following
                </Text>
              </Pressable>
            </>
          ) : null}
        </View>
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
      <ProfileSections username={profile.username} />
    </View>
  );
}

type Section = "posts" | "recordings" | "saved";
const SECTIONS: { id: Section; label: string }[] = [
  { id: "posts", label: "Posts" },
  { id: "recordings", label: "Recordings" },
  { id: "saved", label: "Saved" },
];

/** Posts | Recordings | Saved, under the profile header. */
function ProfileSections({ username }: { username: string }) {
  const { palette } = useTheme();
  const params = useLocalSearchParams<{ section?: string }>();
  const asked = params.section === "saved" || params.section === "recordings" ? params.section : null;
  const [section, setSection] = useState<Section>(asked ?? "posts");
  // A link (`?section=saved`) can switch it while the tab stays mounted.
  const [lastAsked, setLastAsked] = useState(asked);
  if (asked !== lastAsked) {
    setLastAsked(asked);
    if (asked) setSection(asked);
  }
  const recordings = useMyRecordings();
  const [now] = useState(() => Date.now());
  const soon = (recordings.data ?? []).some((r) => !r.deleted && expiresSoon(r.expiresAt, now));

  return (
    <View style={styles.sections}>
      <View style={[styles.strip, { borderBottomColor: palette.rule }]} accessibilityRole="tablist">
        {SECTIONS.map((s) => {
          const active = s.id === section;
          return (
            <Pressable
              key={s.id}
              onPress={() => setSection(s.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={s.id === "recordings" && soon ? "Recordings, one is to be deleted soon" : s.label}
              style={[styles.stripItem, active && { borderBottomColor: palette.ink }]}
            >
              <Text style={[styles.stripText, { color: active ? palette.ink : palette.quiet }]}>{s.label}</Text>
              {s.id === "recordings" && soon ? (
                <View style={[styles.stripDot, { backgroundColor: palette.red }]} />
              ) : null}
            </Pressable>
          );
        })}
      </View>
      {section === "posts" ? (
        <MyPosts username={username} />
      ) : section === "recordings" ? (
        <MyRecordings />
      ) : (
        <SavedSection />
      )}
    </View>
  );
}

function MyPosts({ username }: { username: string }) {
  const router = useRouter();
  const { palette } = useTheme();
  const posts = useProfilePosts(username);
  const [now] = useState(() => Date.now());
  const list = flattenPosts(posts.data?.pages);

  if (posts.isPending) {
    return <ActivityIndicator style={styles.sectionLoading} color={palette.quiet} />;
  }
  if (posts.isError && !posts.data) {
    return (
      <View style={styles.sectionEmpty}>
        <Text style={[styles.emptyText, { color: palette.quiet }]}>Your posts couldn&apos;t be loaded.</Text>
        <Pressable onPress={() => void posts.refetch()} hitSlop={8} accessibilityRole="button">
          <Text style={[styles.textLink, { color: palette.ink }]}>Try again</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View>
      <Pressable
        onPress={() => router.push("/post/new")}
        accessibilityRole="button"
        style={({ pressed }) => [styles.writeRow, { borderBottomColor: palette.rule }, pressed && styles.pressed]}
      >
        <Text style={[styles.writeText, { color: palette.quiet }]}>Write a post…</Text>
      </Pressable>
      {list.length === 0 ? (
        <View style={styles.sectionEmpty}>
          <Text style={[styles.emptyTitle, { color: palette.ink }]}>No posts yet</Text>
          <Text style={[styles.emptyText, { color: palette.quiet }]}>
            What you post shows here and in your followers&apos; Following tab.
          </Text>
        </View>
      ) : null}
      {list.map((post, i) => (
        <View key={post.id} style={i > 0 ? { borderTopWidth: 1, borderTopColor: palette.rule } : null}>
          <PostCard post={post} now={now} />
        </View>
      ))}
      {posts.hasNextPage ? (
        <Pressable
          onPress={() => void posts.fetchNextPage()}
          disabled={posts.isFetchingNextPage}
          accessibilityRole="button"
          style={({ pressed }) => [styles.outlineBtn, { borderColor: palette.ink }, pressed && styles.pressed]}
        >
          {posts.isFetchingNextPage ? (
            <ActivityIndicator size="small" color={palette.ink} />
          ) : (
            <Text style={[styles.outlineText, { color: palette.ink }]}>Show more</Text>
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

/** The host's recordings, as in You → Your recordings (which has the full explanation). */
function MyRecordings() {
  const router = useRouter();
  const { palette } = useTheme();
  const { data, isPending, isError, refetch } = useMyRecordings();
  const [now] = useState(() => Date.now());

  if (isPending) return <ActivityIndicator style={styles.sectionLoading} color={palette.quiet} />;
  if (isError && !data) {
    return (
      <View style={styles.sectionEmpty}>
        <Text style={[styles.emptyText, { color: palette.quiet }]}>Your recordings couldn&apos;t be loaded.</Text>
        <Pressable onPress={() => void refetch()} hitSlop={8} accessibilityRole="button">
          <Text style={[styles.textLink, { color: palette.ink }]}>Try again</Text>
        </Pressable>
      </View>
    );
  }
  if (!data || data.length === 0) {
    return (
      <View style={styles.sectionEmpty}>
        <Text style={[styles.emptyTitle, { color: palette.ink }]}>No recordings yet</Text>
        <Text style={[styles.emptyText, { color: palette.quiet }]}>
          When you host a Chautari room, press the cassette in its top bar to record it.
        </Text>
      </View>
    );
  }
  return (
    <View>
      <Text style={[styles.sectionNote, { color: palette.quiet }]}>
        Only you can hear a recording until you share or publish it. One nobody else can hear is deleted 10
        days after the room.
      </Text>
      {data.map((rec) => (
        <RecordingRow key={rec.id} rec={rec} now={now} onOpen={() => router.push(`/recordings/${rec.id}`)} />
      ))}
    </View>
  );
}

function SignedOut({ withSaved }: { withSaved?: boolean }) {
  const router = useRouter();
  const { palette } = useTheme();
  return (
    <View>
      <Invitation
        title="Sign in to join the conversation"
        body="Reading is free. An account lets you follow people, host and speak in Chautari rooms, and post."
        action="Sign in"
        onPress={() => router.push("/sign-in")}
        hideAction={!isClerkConfigured}
      />
      {withSaved ? (
        <View style={styles.sections}>
          <View style={[styles.strip, { borderBottomColor: palette.rule }]}>
            <View style={[styles.stripItem, { borderBottomColor: palette.ink }]}>
              <Text style={[styles.stripText, { color: palette.ink }]}>Saved</Text>
            </View>
          </View>
          <SavedSection />
        </View>
      ) : null}
    </View>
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
  statsRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14 },
  stats: { fontFamily: fontFamilies.sansRegular, fontSize: 14 },
  statValue: { fontFamily: fontFamilies.sansMedium, fontVariant: ["tabular-nums"] },
  coinStrip: { marginTop: 14, paddingBottom: 12, borderBottomWidth: 1 },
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
  sections: { marginTop: 24 },
  strip: { flexDirection: "row", borderBottomWidth: 1 },
  stripItem: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
    marginBottom: -1,
  },
  stripText: { fontFamily: fontFamilies.sansMedium, fontSize: 12, letterSpacing: 1.3, textTransform: "uppercase" },
  stripDot: { width: 7, height: 7, borderRadius: 3.5 },
  sectionLoading: { marginTop: 32 },
  sectionEmpty: { alignItems: "center", paddingVertical: 32 },
  sectionNote: { fontFamily: fontFamilies.sansRegular, fontSize: 12.5, lineHeight: 18, marginTop: 12 },
  emptyTitle: { fontFamily: fontFamilies.serifMedium, fontSize: 19 },
  emptyText: { fontFamily: fontFamilies.sansRegular, fontSize: 14, lineHeight: 20, marginTop: 6, textAlign: "center" },
  textLink: { fontFamily: fontFamilies.sansMedium, fontSize: 13, marginTop: 12, textDecorationLine: "underline" },
  writeRow: { paddingVertical: 16, borderBottomWidth: 1 },
  writeText: { fontFamily: fontFamilies.sansRegular, fontSize: 15 },
  pressed: { opacity: 0.75 },
});
