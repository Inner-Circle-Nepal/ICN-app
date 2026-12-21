import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies } from "@/theme/tokens";
import { flattenPosts, useProfilePosts } from "@/features/posts/usePosts";

import { PostCard } from "./PostCard";

/**
 * A reader's posts, newest first, for a profile that scrolls as a whole
 * (You's Posts section, another reader's profile): the first page, then
 * "Show more". Must be used inside a ClerkProvider.
 */
export function ProfilePosts({
  username,
  emptyTitle,
  emptyText,
}: {
  username: string;
  emptyTitle: string;
  emptyText: string;
}) {
  const { palette } = useTheme();
  const posts = useProfilePosts(username);
  const [now] = useState(() => Date.now());
  const list = flattenPosts(posts.data?.pages);

  if (posts.isPending) {
    return <ActivityIndicator style={styles.loading} color={palette.quiet} />;
  }
  if (posts.isError && !posts.data) {
    return (
      <View style={styles.empty}>
        <Text style={[styles.text, { color: palette.quiet }]}>The posts couldn&apos;t be loaded.</Text>
        <Pressable onPress={() => void posts.refetch()} hitSlop={8} accessibilityRole="button">
          <Text style={[styles.link, { color: palette.ink }]}>Try again</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View>
      {list.length === 0 ? (
        <View style={styles.empty}>
          <Text style={[styles.title, { color: palette.ink }]}>{emptyTitle}</Text>
          <Text style={[styles.text, { color: palette.quiet }]}>{emptyText}</Text>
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
          style={({ pressed }) => [styles.more, { borderColor: palette.ink }, pressed && styles.pressed]}
        >
          {posts.isFetchingNextPage ? (
            <ActivityIndicator size="small" color={palette.ink} />
          ) : (
            <Text style={[styles.moreText, { color: palette.ink }]}>Show more</Text>
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: 32 },
  empty: { alignItems: "center", paddingVertical: 32 },
  title: { fontFamily: fontFamilies.serifMedium, fontSize: 19, textAlign: "center" },
  text: { fontFamily: fontFamilies.sansRegular, fontSize: 14, lineHeight: 20, marginTop: 6, textAlign: "center" },
  link: { fontFamily: fontFamilies.sansMedium, fontSize: 13, marginTop: 12, textDecorationLine: "underline" },
  more: { marginTop: 16, borderWidth: 1, paddingVertical: 12, alignItems: "center" },
  moreText: { fontFamily: fontFamilies.sansMedium, fontSize: 12, letterSpacing: 1.4, textTransform: "uppercase" },
  pressed: { opacity: 0.75 },
});
