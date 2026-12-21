import { useEffect } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from "react-native";
import Reanimated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { usePathname, useRouter, type Href } from "expo-router";
import Svg, { Path, Rect } from "react-native-svg";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing } from "@/theme/tokens";
import { useInActiveRoom } from "@/features/chautari/ActiveRoom";
import { clockTime } from "@/features/recordings/format";
import {
  stopRecordingPlayback,
  toggleRecording,
  useNowPlaying,
} from "@/features/recordings/nowPlaying";

const ARTWORK = require("../../../assets/icn-mark-ink.png");

/**
 * The recording that's playing, on every screen but its own, above the tab
 * bar (like `MiniRoomBar` for a room). Tap to open it; play/pause; × stops it
 * and takes it out of the notification shade.
 *
 * Mounted once in the root layout, so it is also where a Chautari room
 * starting stops the recording (the two would play at once).
 */
export function RecordingMiniBar() {
  const router = useRouter();
  const pathname = usePathname();
  const { palette } = useTheme();
  const now = useNowPlaying();
  const inRoom = useInActiveRoom();

  useEffect(() => {
    if (inRoom) stopRecordingPlayback();
  }, [inRoom]);

  const item = now.item;
  if (!item || inRoom) return null;
  if (decodeURIComponent(pathname) === item.route) return null;

  const loading = now.phase === "loading" || now.buffering;
  const status =
    now.phase === "failed"
      ? "Couldn't load the audio"
      : `${clockTime(now.position)} / ${clockTime(now.duration)}`;
  const progress = now.duration > 0 ? Math.min(1, now.position / now.duration) : 0;

  return (
    <Reanimated.View
      entering={FadeInDown.duration(240)}
      exiting={FadeOutDown.duration(200)}
      style={[styles.bar, { backgroundColor: palette.ink }]}
    >
      <View style={styles.track}>
        <View style={[StyleSheet.absoluteFill, styles.trackBack, { backgroundColor: palette.paper }]} />
        <View style={[styles.fill, { width: `${progress * 100}%`, backgroundColor: palette.red }]} />
      </View>
      <View style={styles.row}>
        <Pressable
          onPress={() => router.push(item.route as Href)}
          accessibilityRole="button"
          accessibilityLabel={`Open ${item.title}. ${status}.`}
          style={({ pressed }) => [styles.main, pressed && styles.pressed]}
        >
          <Image source={ARTWORK} style={styles.art} accessibilityIgnoresInvertColors />
          <View style={styles.text}>
            <Text style={[styles.title, { color: palette.paper }]} numberOfLines={1}>
              {item.title}
            </Text>
            <Text style={[styles.status, { color: palette.paper }]} numberOfLines={1}>
              {[item.subtitle, status].filter(Boolean).join(" · ")}
            </Text>
          </View>
        </Pressable>
        <Pressable
          onPress={toggleRecording}
          disabled={now.phase !== "ready"}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={now.playing ? "Pause" : "Play"}
          style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
        >
          {loading && now.phase !== "failed" ? (
            <ActivityIndicator size="small" color={palette.paper} />
          ) : now.playing ? (
            <Svg width={22} height={22} viewBox="0 0 24 24">
              <Rect x={6} y={5} width={4} height={14} rx={1} fill={palette.paper} />
              <Rect x={14} y={5} width={4} height={14} rx={1} fill={palette.paper} />
            </Svg>
          ) : (
            <Svg width={22} height={22} viewBox="0 0 24 24">
              <Path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill={palette.paper} />
            </Svg>
          )}
        </Pressable>
        <Pressable
          onPress={stopRecordingPlayback}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Stop playing ${item.title}`}
          style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
        >
          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
            <Path d="M6 6l12 12M18 6L6 18" stroke={palette.paper} strokeWidth={1.8} strokeLinecap="round" />
          </Svg>
        </Pressable>
      </View>
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  bar: { minHeight: 56 },
  track: { height: 2 },
  trackBack: { opacity: 0.2 },
  fill: { height: 2 },
  row: { flexDirection: "row", alignItems: "center", paddingLeft: spacing.gutter, paddingRight: 6 },
  main: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 },
  art: { width: 36, height: 36, borderRadius: 4 },
  text: { flex: 1, minWidth: 0 },
  title: { fontFamily: fontFamilies.serifMedium, fontSize: 15.5 },
  status: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 12,
    opacity: 0.75,
    marginTop: 1,
    fontVariant: ["tabular-nums"],
  },
  btn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.75 },
});
