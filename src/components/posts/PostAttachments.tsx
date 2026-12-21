import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import Svg, { Path, Rect } from "react-native-svg";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies } from "@/theme/tokens";
import { useInActiveRoom } from "@/features/chautari/ActiveRoom";
import { lengthLabel } from "@/features/recordings/format";
import { playRecording, toggleRecording, useNowPlaying } from "@/features/recordings/nowPlaying";
import { getPostAudio, type PostStory, type PostView } from "@/lib/api/posts";
import { imageSource, sizedImageUrl } from "@/utils/images";

/** One of our stories, shared in a post: tap to read it. */
export function PostStoryCard({ story }: { story: PostStory }) {
  const router = useRouter();
  const { palette } = useTheme();
  if (!story.available) {
    return (
      <View style={[styles.card, styles.gone, { borderColor: palette.rule }]}>
        <Text style={[styles.goneText, { color: palette.quiet }]}>This story is no longer available.</Text>
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => router.push(`/article/${story.slug}`)}
      accessibilityRole="link"
      accessibilityLabel={`Story: ${story.title}`}
      style={({ pressed }) => [styles.card, { borderColor: palette.rule }, pressed && styles.pressed]}
    >
      {story.imageUrl ? (
        <Image source={imageSource(sizedImageUrl(story.imageUrl, 828))} style={styles.storyImage} contentFit="cover" transition={150} />
      ) : null}
      <View style={styles.storyText}>
        <Text style={[styles.kicker, { color: palette.red }]} numberOfLines={1}>
          {story.section ? `Inner Circle Nepal · ${story.section.replace(/-/g, " ")}` : "Inner Circle Nepal"}
        </Text>
        <Text style={[styles.storyTitle, { color: palette.ink }]} numberOfLines={3}>
          {story.title}
        </Text>
      </View>
    </Pressable>
  );
}

/** A published Chautari recording: plays in the app's player (tray, lock screen). */
export function PostRecording({ post }: { post: PostView }) {
  const { palette } = useTheme();
  const now = useNowPlaying();
  const inRoom = useInActiveRoom();
  const [loading, setLoading] = useState(false);
  const [gone, setGone] = useState(false);
  const rec = post.recording;
  if (!rec) return null;

  const key = `post:${post.id}`;
  const current = now.item?.id === key;
  const playing = current && now.playing;
  const title = rec.title?.trim() || "Chautari recording";
  const host = post.author?.displayName ?? (post.author ? `@${post.author.username}` : null);

  const press = async () => {
    if (current && now.phase === "ready") {
      toggleRecording();
      return;
    }
    setLoading(true);
    try {
      const url = await getPostAudio(post.id);
      if (!url) {
        setGone(true);
        return;
      }
      playRecording({
        id: key,
        title,
        subtitle: host ? `Hosted by ${host}` : null,
        url,
        durationMs: rec.durationMs,
        route: "/following",
      });
    } catch {
      /* offline: the button stays as it was */
    } finally {
      setLoading(false);
    }
  };

  const busy = loading || (current && (now.phase === "loading" || now.buffering));
  return (
    <View style={[styles.card, styles.recording, { borderColor: palette.rule }]}>
      <Pressable
        onPress={() => void press()}
        disabled={inRoom || gone}
        accessibilityRole="button"
        accessibilityLabel={playing ? `Pause ${title}` : `Play ${title}`}
        style={({ pressed }) => [
          styles.play,
          { backgroundColor: palette.ink, opacity: inRoom || gone ? 0.35 : 1 },
          pressed && styles.pressed,
        ]}
      >
        {busy ? (
          <ActivityIndicator color={palette.paper} />
        ) : playing ? (
          <Svg width={18} height={18} viewBox="0 0 24 24">
            <Rect x={6} y={5} width={4} height={14} rx={1} fill={palette.paper} />
            <Rect x={14} y={5} width={4} height={14} rx={1} fill={palette.paper} />
          </Svg>
        ) : (
          <Svg width={18} height={18} viewBox="0 0 24 24">
            <Path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill={palette.paper} />
          </Svg>
        )}
      </Pressable>
      <View style={styles.storyText}>
        <Text style={[styles.kicker, { color: palette.red }]}>Chautari recording</Text>
        <Text style={[styles.recTitle, { color: palette.ink }]} numberOfLines={2}>
          {title}
        </Text>
        <Text style={[styles.recMeta, { color: palette.quiet }]}>
          {gone
            ? "No longer available"
            : inRoom
              ? "Leave your Chautari room to listen"
              : (lengthLabel(rec.durationMs) ?? "")}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: 10, borderWidth: 1, borderRadius: 10, overflow: "hidden" },
  gone: { padding: 14 },
  goneText: { fontFamily: fontFamilies.sansRegular, fontSize: 13 },
  storyImage: { width: "100%", aspectRatio: 1.9 },
  storyText: { flex: 1, minWidth: 0, padding: 12 },
  kicker: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 10.5,
    letterSpacing: 1.1,
    textTransform: "uppercase",
  },
  storyTitle: { fontFamily: fontFamilies.serifMedium, fontSize: 17, lineHeight: 22, marginTop: 4 },
  recording: { flexDirection: "row", alignItems: "center", paddingLeft: 12 },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  recTitle: { fontFamily: fontFamilies.serifMedium, fontSize: 16, lineHeight: 21, marginTop: 3 },
  recMeta: { fontFamily: fontFamilies.sansRegular, fontSize: 12, marginTop: 2 },
  pressed: { opacity: 0.75 },
});
