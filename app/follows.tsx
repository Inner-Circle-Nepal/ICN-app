import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { isClerkConfigured } from "@/constants/config";
import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing } from "@/theme/tokens";
import { Avatar } from "@/components/chautari/Avatar";
import { BackBar } from "@/components/recordings/BackBar";
import { ConfirmSheet, type ConfirmRequest } from "@/components/ConfirmSheet";
import { EmptyState } from "@/components/EmptyState";
import { ErrorMessage } from "@/components/ErrorMessage";
import { ErrorState } from "@/components/ErrorState";
import { useToast } from "@/components/Toast";
import { ReaderApiError, type FollowListKind, type FollowPerson } from "@/lib/api/readerProfile";
import { useMyProfile } from "@/features/profile/useMyProfile";
import { useFollowStatus } from "@/features/profile/useFollow";
import { useFollowFromList, useFollowList } from "@/features/profile/useFollowList";
import { countLabel, flattenPeople } from "@/features/profile/followList";

/**
 * Your followers and the people you follow (`/follows?list=followers|following`),
 * opened from the counts on the You tab. Private to you for now (decided
 * 2026-12-18): the site refuses anyone else, so other profiles show the
 * counts only. Each row opens that profile; Followers offers Follow back,
 * Following lets you unfollow (asked first). `docs/contracts/profiles.md`.
 */
export default function FollowsScreen() {
  const { palette } = useTheme();
  return (
    <View style={[styles.screen, { backgroundColor: palette.paper }]}>
      <BackBar label="You" fallback="/you" />
      {isClerkConfigured ? (
        <FollowsActive />
      ) : (
        <EmptyState kicker="Following" title="No accounts here" description="This version of the app has no accounts." />
      )}
    </View>
  );
}

function FollowsActive() {
  const router = useRouter();
  const { palette } = useTheme();
  const params = useLocalSearchParams<{ list?: string }>();
  const [list, setList] = useState<FollowListKind>(params.list === "following" ? "following" : "followers");
  const { profile, isSignedIn, isLoading } = useMyProfile();
  const status = useFollowStatus(profile?.username);

  if (isLoading) {
    return <ActivityIndicator style={styles.loading} color={palette.quiet} />;
  }
  if (!isSignedIn || !profile) {
    return (
      <EmptyState
        kicker="Following"
        title="Sign in to see who follows you"
        description="Your followers and the people you follow are visible only to you."
        actionLabel="Sign in"
        onAction={() => router.push("/sign-in")}
      />
    );
  }

  const counts = {
    followers: status.data?.follower_count,
    following: status.data?.following_count,
  };
  return (
    <>
      <View style={[styles.strip, { borderBottomColor: palette.rule }]} accessibilityRole="tablist">
        {(["followers", "following"] as const).map((id) => {
          const active = id === list;
          const n = counts[id];
          return (
            <Pressable
              key={id}
              onPress={() => setList(id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={[styles.stripItem, active && { borderBottomColor: palette.ink }]}
            >
              <Text style={[styles.stripText, { color: active ? palette.ink : palette.quiet }]}>
                {n === undefined ? (id === "followers" ? "Followers" : "Following") : countLabel(n, id)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <PeopleList key={list} list={list} username={profile.username} />
    </>
  );
}

function PeopleList({ list, username }: { list: FollowListKind; username: string }) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const query = useFollowList(list, username);
  const change = useFollowFromList(username);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const people = flattenPeople(query.data?.pages);

  const act = (person: FollowPerson) => {
    const run = (follow: boolean) =>
      change.mutate(
        { username: person.username, follow },
        {
          onError: (e) =>
            toast.show({
              icon: "info",
              message: e instanceof ReaderApiError ? e.message : "That didn't work. Try again.",
            }),
        },
      );
    if (!person.is_following) {
      run(true);
      return;
    }
    setConfirm({
      title: `Unfollow @${person.username}?`,
      message: "Their posts and rooms stop showing in your Following tab.",
      confirmLabel: "Unfollow",
      cancelLabel: "Keep following",
      onConfirm: () => run(false),
    });
  };

  if (query.isPending) return <ActivityIndicator style={styles.loading} color={palette.quiet} />;
  if (query.isError && !query.data) {
    const reason = query.error instanceof ReaderApiError ? query.error.reason : null;
    if (reason === "lists_private" || reason === "profile_not_found") {
      return <EmptyState kicker="Following" title="This list isn't available" description={query.error.message} />;
    }
    return (
      <ErrorState
        title="Connection issue"
        message="The list couldn't be loaded. Check your connection and try again."
        onRetry={() => void query.refetch()}
      />
    );
  }

  return (
    <>
      <FlatList
        data={people}
        keyExtractor={(p) => p.username}
        contentContainerStyle={[styles.list, { paddingBottom: Math.max(40, insets.bottom + 24) }]}
        renderItem={({ item }) => <PersonRow person={item} list={list} onAct={() => act(item)} />}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={[styles.emptyTitle, { color: palette.ink }]}>
              {list === "followers" ? "No followers yet" : "You don't follow anyone yet"}
            </Text>
            <Text style={[styles.emptyText, { color: palette.quiet }]}>
              {list === "followers"
                ? "When someone follows you, they show up here. Only you can see this list."
                : "Follow people from their profiles to see their posts and rooms in Following."}
            </Text>
          </View>
        }
        ListFooterComponent={
          query.isFetchingNextPage ? (
            <ActivityIndicator style={styles.more} color={palette.quiet} />
          ) : query.isFetchNextPageError ? (
            <ErrorMessage
              compact
              message="More couldn't be loaded."
              action={{ label: "Try again", onPress: () => void query.fetchNextPage() }}
              style={styles.more}
            />
          ) : undefined
        }
        onEndReachedThreshold={0.6}
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage && !query.isFetchNextPageError) {
            void query.fetchNextPage();
          }
        }}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching && !query.isFetchingNextPage}
            onRefresh={() => void query.refetch()}
            tintColor={palette.quiet}
            colors={[palette.ink]}
          />
        }
      />
      <ConfirmSheet request={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}

function PersonRow({ person, list, onAct }: { person: FollowPerson; list: FollowListKind; onAct: () => void }) {
  const router = useRouter();
  const { palette } = useTheme();
  const following = person.is_following;
  const label = following ? "Following" : list === "followers" ? "Follow back" : "Follow";
  return (
    <View style={[styles.row, { borderBottomColor: palette.rule }]}>
      <Pressable
        onPress={() => router.push(`/user/${encodeURIComponent(person.username)}`)}
        accessibilityRole="button"
        accessibilityLabel={`${person.display_name}, @${person.username}`}
        style={styles.who}
      >
        <Avatar name={person.display_name} imageUrl={person.avatar_url} size="md" />
        <View style={styles.text}>
          <Text style={[styles.name, { color: palette.ink }]} numberOfLines={1}>
            {person.display_name}
          </Text>
          <Text style={[styles.handle, { color: palette.quiet }]} numberOfLines={1}>
            @{person.username}
          </Text>
        </View>
      </Pressable>
      <Pressable
        onPress={onAct}
        accessibilityRole="button"
        accessibilityLabel={following ? `Unfollow @${person.username}` : `${label} @${person.username}`}
        style={({ pressed }) => [
          styles.btn,
          following
            ? { borderColor: palette.rule, backgroundColor: "transparent" }
            : { borderColor: palette.ink, backgroundColor: palette.ink },
          pressed && styles.pressed,
        ]}
      >
        <Text style={[styles.btnText, { color: following ? palette.ink : palette.paper }]}>{label}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  loading: { marginTop: 64 },
  strip: { flexDirection: "row", borderBottomWidth: 1, paddingHorizontal: spacing.gutter },
  stripItem: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 13,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
    marginBottom: -1,
  },
  stripText: { fontFamily: fontFamilies.sansMedium, fontSize: 12, letterSpacing: 1.2, textTransform: "uppercase" },
  list: { paddingHorizontal: spacing.gutter, flexGrow: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12, borderBottomWidth: 1 },
  who: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 },
  text: { flex: 1, minWidth: 0 },
  name: { fontFamily: fontFamilies.sansMedium, fontSize: 15 },
  handle: { fontFamily: fontFamilies.sansRegular, fontSize: 12.5, marginTop: 1 },
  btn: {
    minWidth: 100,
    height: 34,
    borderWidth: 1,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  btnText: { fontFamily: fontFamilies.sansMedium, fontSize: 12, letterSpacing: 0.6 },
  more: { marginVertical: 18 },
  empty: { alignItems: "center", paddingTop: 56, paddingHorizontal: 12 },
  emptyTitle: { fontFamily: fontFamilies.serifMedium, fontSize: 20, textAlign: "center" },
  emptyText: { fontFamily: fontFamilies.sansRegular, fontSize: 14, lineHeight: 20, marginTop: 6, textAlign: "center" },
  pressed: { opacity: 0.7 },
});
