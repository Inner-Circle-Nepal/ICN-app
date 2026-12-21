import { memo, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import Svg, { Circle } from "react-native-svg";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies } from "@/theme/tokens";
import { Avatar } from "@/components/chautari/Avatar";
import { BottomSheet } from "@/components/chautari/BottomSheet";
import { ReportForm } from "@/components/chautari/ReportForm";
import { ConfirmSheet, type ConfirmRequest } from "@/components/ConfirmSheet";
import { useToast } from "@/components/Toast";
import { ReaderApiError } from "@/lib/api/readerProfile";
import type { PostView } from "@/lib/api/posts";
import { useDeletePost } from "@/features/posts/usePosts";
import { postTime } from "@/features/posts/text";
import { useSendReport } from "@/features/reports/useSendReport";

import { PostPhotos } from "./PostPhotos";
import { PostRecording, PostStoryCard } from "./PostAttachments";

/**
 * One post, in the Following feed and on a profile: who, when, the words,
 * then its photos, shared story or recording. The ⋯ offers Delete on your
 * own (asked first) and Report on anyone else's. `now` is passed down so a
 * list re-renders its times together.
 */
export const PostCard = memo(function PostCard({ post, now }: { post: PostView; now: number }) {
  const router = useRouter();
  const { palette } = useTheme();
  const toast = useToast();
  const remove = useDeletePost();
  const report = useSendReport();
  const [menu, setMenu] = useState<"closed" | "menu" | "report">("closed");
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const author = post.author;
  const name = author?.displayName?.trim() || (author ? `@${author.username}` : "Someone");
  const openAuthor = () => {
    if (author) router.push(`/user/${encodeURIComponent(author.username)}`);
  };

  const askDelete = () => {
    setMenu("closed");
    // Opened from the closing menu: iOS shows it only once that has gone.
    setTimeout(() => setConfirm({
      title: "Delete this post?",
      message:
        post.kind === "recording"
          ? "It comes off your profile and your followers' feeds, and the recording is no longer published."
          : "It comes off your profile and your followers' feeds.",
      confirmLabel: "Delete",
      cancelLabel: "Keep it",
      destructive: true,
      onConfirm: async () => {
        try {
          await remove.mutateAsync(post.id);
          toast.show({ icon: "check", message: "Post deleted." });
        } catch (e) {
          toast.show({
            icon: "info",
            message: e instanceof ReaderApiError ? e.message : "It couldn't be deleted. Try again.",
          });
        }
      },
    }), Platform.OS === "ios" ? 350 : 0);
  };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Pressable onPress={openAuthor} accessibilityRole="button" accessibilityLabel={`${name}'s profile`}>
          <Avatar name={name} imageUrl={author?.avatarUrl ?? null} size="md" />
        </Pressable>
        <Pressable onPress={openAuthor} style={styles.who} accessibilityElementsHidden>
          <Text style={[styles.name, { color: palette.ink }]} numberOfLines={1}>
            {name}
          </Text>
          <Text style={[styles.meta, { color: palette.quiet }]} numberOfLines={1}>
            {[author ? `@${author.username}` : null, postTime(post.createdAt, now)].filter(Boolean).join(" · ")}
          </Text>
        </Pressable>
        <Pressable
          onPress={() => setMenu("menu")}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Post options"
          style={styles.more}
        >
          <Svg width={20} height={20} viewBox="0 0 24 24">
            <Circle cx={5} cy={12} r={1.7} fill={palette.quiet} />
            <Circle cx={12} cy={12} r={1.7} fill={palette.quiet} />
            <Circle cx={19} cy={12} r={1.7} fill={palette.quiet} />
          </Svg>
        </Pressable>
      </View>

      {post.body ? (
        <Text style={[styles.body, { color: palette.ink }]} selectable>
          {post.body}
        </Text>
      ) : null}
      <PostPhotos photos={post.photos} />
      {post.story ? <PostStoryCard story={post.story} /> : null}
      {post.kind === "recording" ? <PostRecording post={post} /> : null}

      <BottomSheet visible={menu !== "closed"} onClose={() => setMenu("closed")}>
        {menu === "report" ? (
          <ReportForm
            heading={`Report ${name}'s post`}
            question="What's wrong with this post?"
            onBack={() => setMenu("menu")}
            onSubmit={(reason, details) => {
              setMenu("closed");
              report.mutate(
                { target: { kind: "post", postId: post.id }, reason, details },
                {
                  onSuccess: (message) => toast.show({ icon: "check", message }),
                  onError: (e) =>
                    toast.show({
                      icon: "info",
                      message: e instanceof ReaderApiError ? e.message : "Your report wasn't sent. Try again.",
                    }),
                },
              );
            }}
          />
        ) : (
          <View>
            {post.mine ? (
              <MenuRow label="Delete post" danger onPress={askDelete} />
            ) : (
              <MenuRow label="Report post" onPress={() => setMenu("report")} />
            )}
            {author ? (
              <MenuRow
                label={`View @${author.username}`}
                onPress={() => {
                  setMenu("closed");
                  openAuthor();
                }}
              />
            ) : null}
          </View>
        )}
      </BottomSheet>
      <ConfirmSheet request={confirm} onClose={() => setConfirm(null)} />
    </View>
  );
});

function MenuRow({ label, danger, onPress }: { label: string; danger?: boolean; onPress: () => void }) {
  const { palette } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.menuRow, { borderBottomColor: palette.rule }, pressed && styles.pressed]}
    >
      <Text style={[styles.menuText, { color: danger ? palette.red : palette.ink }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: 16 },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  who: { flex: 1, minWidth: 0 },
  name: { fontFamily: fontFamilies.sansMedium, fontSize: 15 },
  meta: { fontFamily: fontFamilies.sansRegular, fontSize: 12.5, marginTop: 1 },
  more: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  body: { fontFamily: fontFamilies.sansRegular, fontSize: 15.5, lineHeight: 23, marginTop: 10 },
  menuRow: { paddingVertical: 16, borderBottomWidth: 1 },
  menuText: { fontFamily: fontFamilies.sansMedium, fontSize: 16 },
  pressed: { opacity: 0.7 },
});
