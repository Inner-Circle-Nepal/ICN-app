import { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "@clerk/expo";
import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import Svg, { Path } from "react-native-svg";

import { isClerkConfigured } from "@/constants/config";
import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing } from "@/theme/tokens";
import { Avatar } from "@/components/chautari/Avatar";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { ErrorMessage } from "@/components/ErrorMessage";
import { PostCard } from "@/components/posts/PostCard";
import { useMyProfile } from "@/features/profile/useMyProfile";
import { followErrorText, useFollowMutation } from "@/features/profile/useFollow";
import { feedKey, flattenPosts, useFeed } from "@/features/posts/usePosts";
import { roomWhen } from "@/features/posts/text";
import type { FeedRoom, FollowSuggestion, PostView } from "@/lib/api/posts";
import { useTabReselectTop } from "@/lib/navigation/useTabReselectTop";

/**
 * The Following tab (replaced Saved in the bottom bar, 2026-12-21): what the
 * people you follow are doing. Their live and booked rooms first, then
 * their posts, newest first, no ranking (decided 2026-12-04). Following
 * nobody, it suggests people. The + in the header writes a post, which goes
 * to your profile (your own never show here). Server: `GET /api/reader/feed`
 * (`docs/contracts/posts.md`).
 */
export default function FollowingScreen() {
  const { palette } = useTheme();
  return (
    <View style={[styles.screen, { backgroundColor: palette.paper }]}>
      {isClerkConfigured ? <FollowingActive /> : <Frame canPost={false}><SignedOut /></Frame>}
    </View>
  );
}

function Frame({ canPost, children }: { canPost: boolean; children: React.ReactNode }) {
  const router = useRouter();
  const { palette } = useTheme();
  return (
    <>
      <View style={[styles.topBar, { borderBottomColor: palette.rule }]}>
        <Text style={[styles.topTitle, { color: palette.ink }]}>Following</Text>
        {canPost ? (
          <Pressable
            onPress={() => router.push("/post/new")}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Write a post"
            style={({ pressed }) => [styles.plus, { backgroundColor: palette.ink }, pressed && styles.pressed]}
          >
            <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
              <Path d="M12 5v14M5 12h14" stroke={palette.paper} strokeWidth={2.2} strokeLinecap="round" />
            </Svg>
          </Pressable>
        ) : null}
      </View>
      {children}
    </>
  );
}

function FollowingActive() {
  const router = useRouter();
  const { palette } = useTheme();
  const { isLoaded } = useAuth();
  const { profile, isSignedIn, isLoading, needsCompletion } = useMyProfile();

  if (!isLoaded || (isSignedIn && isLoading)) {
    return (
      <Frame canPost={false}>
        <View style={styles.loading}>
          <ActivityIndicator color={palette.quiet} />
        </View>
      </Frame>
    );
  }
  if (!isSignedIn) {
    return (
      <Frame canPost={false}>
        <SignedOut />
      </Frame>
    );
  }
  if (needsCompletion || !profile) {
    return (
      <Frame canPost={false}>
        <EmptyState
          kicker="Following"
          title="Finish setting up your profile"
          description="Choose a name and username, then follow people to see their posts and rooms here."
          actionLabel="Set up profile"
          onAction={() => router.push("/profile/complete")}
        />
      </Frame>
    );
  }
  return (
    <Frame canPost>
      <Feed />
    </Frame>
  );
}

function SignedOut() {
  const router = useRouter();
  return (
    <EmptyState
      kicker="Following"
      title="Follow people you want to hear from"
      description="Their posts, live rooms and booked rooms show up here. Sign in to follow and to post."
      actionLabel={isClerkConfigured ? "Sign in" : undefined}
      onAction={isClerkConfigured ? () => router.push("/sign-in") : undefined}
    />
  );
}

function Feed() {
  const { palette } = useTheme();
  const feed = useFeed();
  const listRef = useRef<FlatList<PostView>>(null);
  const [now, setNow] = useState(() => Date.now());

  // Times ("5m") move on when the tab comes back into view.
  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
    }, []),
  );

  const refresh = useCallback(async () => {
    setNow(Date.now());
    await feed.refetch();
  }, [feed]);
  const onScroll = useTabReselectTop(
    "/following",
    () => listRef.current?.scrollToOffset({ offset: 0, animated: true }),
    () => void refresh(),
  );

  const first = feed.data?.pages[0];
  const posts = useMemo(
    () => flattenPosts(feed.data?.pages.map((p) => ("posts" in p ? p : null))),
    [feed.data],
  );

  if (feed.isPending) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={palette.quiet} />
      </View>
    );
  }
  if (feed.isError && !feed.data) {
    return (
      <ErrorState
        title="Connection issue"
        message="Your feed couldn't be loaded. Check your connection and try again."
        onRetry={() => void feed.refetch()}
      />
    );
  }
  if (first && first.following === 0 && "suggestions" in first) {
    return <Suggestions people={first.suggestions} onRefresh={refresh} />;
  }

  const rooms = first && "rooms" in first ? first.rooms : [];
  return (
    <FlatList
      ref={listRef}
      data={posts}
      keyExtractor={(p) => p.id}
      onScroll={onScroll}
      scrollEventThrottle={64}
      contentContainerStyle={styles.list}
      ItemSeparatorComponent={() => <View style={[styles.sep, { backgroundColor: palette.rule }]} />}
      renderItem={({ item }) => <PostCard post={item} now={now} />}
      ListHeaderComponent={rooms.length > 0 ? <Rooms rooms={rooms} /> : undefined}
      ListEmptyComponent={
        <View style={styles.emptyWrap}>
          <Text style={[styles.emptyTitle, { color: palette.ink }]}>Nothing new yet</Text>
          <Text style={[styles.emptyText, { color: palette.quiet }]}>
            When the people you follow post or open a room, it shows up here.
          </Text>
        </View>
      }
      ListFooterComponent={
        feed.isFetchingNextPage ? (
          <ActivityIndicator style={styles.more} color={palette.quiet} />
        ) : feed.isFetchNextPageError ? (
          <ErrorMessage
            compact
            message="More couldn't be loaded."
            action={{ label: "Try again", onPress: () => void feed.fetchNextPage() }}
            style={styles.more}
          />
        ) : undefined
      }
      onEndReachedThreshold={0.6}
      onEndReached={() => {
        if (feed.hasNextPage && !feed.isFetchingNextPage && !feed.isFetchNextPageError) void feed.fetchNextPage();
      }}
      refreshControl={
        <RefreshControl
          refreshing={feed.isRefetching && !feed.isFetchingNextPage}
          onRefresh={() => void refresh()}
          tintColor={palette.quiet}
          colors={[palette.ink]}
        />
      }
    />
  );
}

/** Live and booked rooms of people you follow, side by side. */
function Rooms({ rooms }: { rooms: FeedRoom[] }) {
  const router = useRouter();
  const { palette } = useTheme();
  return (
    <View style={[styles.rooms, { borderBottomColor: palette.rule }]}>
      <Text style={[styles.label, { color: palette.quiet }]}>Rooms</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.roomRow}>
        {rooms.map((room) => {
          const host = room.host?.displayName ?? (room.host ? `@${room.host.username}` : null);
          const live = room.status === "live";
          return (
            <Pressable
              key={room.slug}
              onPress={() =>
                router.push({
                  pathname: "/chautari/[slug]",
                  params: { slug: room.slug, title: room.title, host: host ?? "", ...(live ? { live: "1" } : {}) },
                })
              }
              accessibilityRole="button"
              accessibilityLabel={`${room.title}. ${roomWhen(room)}${host ? `. Hosted by ${host}` : ""}`}
              style={({ pressed }) => [styles.room, { borderColor: live ? palette.red : palette.rule }, pressed && styles.pressed]}
            >
              {room.bannerUrl ? (
                <Image source={{ uri: room.bannerUrl }} style={styles.roomBanner} contentFit="cover" transition={150} />
              ) : (
                <View style={[styles.roomBanner, { backgroundColor: palette.ink }]} />
              )}
              <View style={styles.roomText}>
                <View style={styles.roomWhenRow}>
                  {live ? <View style={[styles.liveDot, { backgroundColor: palette.red }]} /> : null}
                  <Text style={[styles.roomWhen, { color: live ? palette.red : palette.quiet }]} numberOfLines={1}>
                    {roomWhen(room)}
                  </Text>
                </View>
                <Text style={[styles.roomTitle, { color: palette.ink }]} numberOfLines={2}>
                  {room.title}
                </Text>
                {host ? (
                  <Text style={[styles.roomHost, { color: palette.quiet }]} numberOfLines={1}>
                    {host}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Following nobody yet: people to follow. "See your feed" once you follow one. */
function Suggestions({ people, onRefresh }: { people: FollowSuggestion[]; onRefresh: () => Promise<void> }) {
  const router = useRouter();
  const { palette } = useTheme();
  const { userId } = useAuth();
  const qc = useQueryClient();
  const follow = useFollowMutation();
  const [followed, setFollowed] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const doFollow = async (username: string) => {
    setError(null);
    setBusy(username);
    try {
      await follow.mutateAsync(username);
      setFollowed((s) => new Set(s).add(username));
    } catch (e) {
      setError(followErrorText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={styles.list}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void onRefresh()} tintColor={palette.quiet} />}
    >
      <Text style={[styles.sugTitle, { color: palette.ink }]}>Find people to follow</Text>
      <Text style={[styles.emptyText, { color: palette.quiet }]}>
        Follow readers and hosts to see their posts and Chautari rooms here.
      </Text>
      {followed.size > 0 ? (
        <Pressable
          onPress={() => void qc.invalidateQueries({ queryKey: feedKey(userId) })}
          accessibilityRole="button"
          style={({ pressed }) => [styles.solid, { backgroundColor: palette.ink }, pressed && styles.pressed]}
        >
          <Text style={[styles.solidText, { color: palette.paper }]}>See your feed</Text>
        </Pressable>
      ) : null}
      {error ? <ErrorMessage compact message={error} onDismiss={() => setError(null)} style={styles.more} /> : null}
      <Pressable
        onPress={() => router.push({ pathname: "/search", params: { tab: "people" } })}
        accessibilityRole="button"
        style={({ pressed }) => [styles.outline, { borderColor: palette.ink }, pressed && styles.pressed]}
      >
        <Text style={[styles.solidText, { color: palette.ink }]}>Search for people</Text>
      </Pressable>
      {people.map((p) => (
        <SuggestionRow
          key={p.username}
          person={p}
          following={followed.has(p.username)}
          busy={busy === p.username}
          onFollow={() => void doFollow(p.username)}
        />
      ))}
    </ScrollView>
  );
}

function SuggestionRow({
  person,
  following,
  busy,
  onFollow,
}: {
  person: FollowSuggestion;
  following: boolean;
  busy: boolean;
  onFollow: () => void;
}) {
  const router = useRouter();
  const { palette } = useTheme();
  return (
    <View style={[styles.sugRow, { borderBottomColor: palette.rule }]}>
      <Pressable
        onPress={() => router.push(`/user/${encodeURIComponent(person.username)}`)}
        accessibilityRole="button"
        accessibilityLabel={`${person.displayName}, @${person.username}`}
        style={styles.sugWho}
      >
        <Avatar name={person.displayName} imageUrl={person.avatarUrl} size="md" />
        <View style={styles.sugText}>
          <Text style={[styles.name, { color: palette.ink }]} numberOfLines={1}>
            {person.displayName}
          </Text>
          <Text style={[styles.meta, { color: palette.quiet }]} numberOfLines={1}>
            @{person.username} · {person.followerCount} {person.followerCount === 1 ? "follower" : "followers"}
          </Text>
          {person.bio ? (
            <Text style={[styles.sugBio, { color: palette.ink2 }]} numberOfLines={2}>
              {person.bio}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        onPress={onFollow}
        disabled={following || busy}
        accessibilityRole="button"
        accessibilityState={{ disabled: following, busy }}
        accessibilityLabel={following ? `Following @${person.username}` : `Follow @${person.username}`}
        style={({ pressed }) => [
          styles.followBtn,
          following
            ? { borderColor: palette.rule, backgroundColor: "transparent" }
            : { borderColor: palette.ink, backgroundColor: palette.ink },
          pressed && styles.pressed,
        ]}
      >
        {busy ? (
          <ActivityIndicator size="small" color={palette.paper} />
        ) : (
          <Text style={[styles.followText, { color: following ? palette.quiet : palette.paper }]}>
            {following ? "Following" : "Follow"}
          </Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.gutter,
    height: 56,
    borderBottomWidth: 1,
  },
  topTitle: { fontFamily: fontFamilies.serifMedium, fontSize: 22 },
  plus: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  loading: { flex: 1, alignItems: "center", paddingTop: 80 },
  list: { paddingHorizontal: spacing.gutter, paddingBottom: 48, flexGrow: 1 },
  sep: { height: 1 },
  more: { marginVertical: 18 },
  label: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 11,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    marginBottom: 10,
  },
  rooms: { paddingTop: 16, paddingBottom: 16, borderBottomWidth: 1 },
  roomRow: { gap: 10, paddingRight: spacing.gutter },
  room: { width: 220, borderWidth: 1, borderRadius: 10, overflow: "hidden" },
  roomBanner: { width: "100%", height: 74 },
  roomText: { padding: 10 },
  roomWhenRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  liveDot: { width: 7, height: 7, borderRadius: 3.5 },
  roomWhen: { fontFamily: fontFamilies.sansMedium, fontSize: 11, letterSpacing: 0.4 },
  roomTitle: { fontFamily: fontFamilies.serifMedium, fontSize: 16, lineHeight: 20, marginTop: 4 },
  roomHost: { fontFamily: fontFamilies.sansRegular, fontSize: 12, marginTop: 4 },
  emptyWrap: { paddingTop: 48, alignItems: "center" },
  emptyTitle: { fontFamily: fontFamilies.serifMedium, fontSize: 20, textAlign: "center" },
  emptyText: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 6,
    textAlign: "center",
  },
  sugTitle: { fontFamily: fontFamilies.serifMedium, fontSize: 22, marginTop: 24, textAlign: "center" },
  sugRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 14, borderBottomWidth: 1 },
  sugWho: { flex: 1, minWidth: 0, flexDirection: "row", gap: 10, alignItems: "center" },
  sugText: { flex: 1, minWidth: 0 },
  sugBio: { fontFamily: fontFamilies.sansRegular, fontSize: 13, lineHeight: 18, marginTop: 3 },
  name: { fontFamily: fontFamilies.sansMedium, fontSize: 15 },
  meta: { fontFamily: fontFamilies.sansRegular, fontSize: 12.5, marginTop: 1 },
  followBtn: {
    minWidth: 92,
    height: 34,
    borderWidth: 1,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  followText: { fontFamily: fontFamilies.sansMedium, fontSize: 12, letterSpacing: 0.8 },
  solid: { marginTop: 18, paddingVertical: 13, alignItems: "center" },
  outline: { marginTop: 18, marginBottom: 8, paddingVertical: 12, alignItems: "center", borderWidth: 1 },
  solidText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 12,
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  pressed: { opacity: 0.75 },
});
