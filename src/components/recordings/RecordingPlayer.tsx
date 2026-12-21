import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies } from "@/theme/tokens";
import { ErrorMessage } from "@/components/ErrorMessage";
import { useInActiveRoom } from "@/features/chautari/ActiveRoom";
import { useRecordingPlayer } from "@/features/recordings/useRecordingPlayer";
import { clockTime } from "@/features/recordings/format";

import { Scrubber } from "./Scrubber";

/**
 * Play / pause and a scrubber for one recording, from its signed link. Used
 * by the host's recording screen and the shared-link screen. Off while a
 * Chautari room is up (the two would play at once), and pauses if one starts.
 */
export function RecordingPlayer({ url, durationMs }: { url: string | null; durationMs: number | null }) {
  const { palette } = useTheme();
  const inRoom = useInActiveRoom();
  const player = useRecordingPlayer(url);
  const [dragAt, setDragAt] = useState<number | null>(null);

  // The file's own length once loaded; the server's until then.
  const duration = player.duration > 0 ? player.duration : (durationMs ?? 0) / 1000;
  const ready = player.phase === "ready" && !inRoom;
  const loading = player.phase === "waiting" || player.phase === "loading" || player.buffering;

  // A room playing means this mustn't: pause if one starts while listening.
  const { playing, toggle } = player;
  useEffect(() => {
    if (inRoom && playing) toggle();
  }, [inRoom, playing, toggle]);

  return (
    <View style={styles.player}>
      <View style={styles.playerRow}>
        <Pressable
          onPress={player.toggle}
          disabled={!ready}
          accessibilityRole="button"
          accessibilityLabel={player.playing ? "Pause" : "Play"}
          accessibilityState={{ disabled: !ready, busy: loading }}
          style={({ pressed }) => [
            styles.playBtn,
            { backgroundColor: palette.ink, opacity: ready ? 1 : 0.35 },
            pressed && styles.pressed,
          ]}
        >
          {loading && !inRoom && player.phase !== "failed" ? (
            <ActivityIndicator color={palette.paper} />
          ) : player.playing ? (
            <PauseIcon color={palette.paper} />
          ) : (
            <PlayIcon color={palette.paper} />
          )}
        </Pressable>
        <View style={styles.scrub}>
          <Scrubber
            position={player.position}
            duration={player.phase === "ready" ? duration : 0}
            disabled={!ready}
            onSeek={player.seek}
            onDragging={setDragAt}
          />
          <View style={styles.times}>
            <Text style={[styles.time, { color: palette.quiet }]}>{clockTime(dragAt ?? player.position)}</Text>
            <Text style={[styles.time, { color: palette.quiet }]}>{clockTime(duration)}</Text>
          </View>
        </View>
      </View>
      {inRoom ? (
        <Text style={[styles.playerNote, { color: palette.quiet }]}>
          You&apos;re in a Chautari room. Leave it to play this recording.
        </Text>
      ) : player.phase === "failed" ? (
        <ErrorMessage compact message="The audio couldn't be loaded. Check your connection, then open the recording again." />
      ) : player.phase === "unavailable" ? (
        <Text style={[styles.playerNote, { color: palette.quiet }]}>
          This version of the app can&apos;t play recordings. Update the app to listen.
        </Text>
      ) : null}
    </View>
  );
}

function PlayIcon({ color }: { color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill={color} />
    </Svg>
  );
}

function PauseIcon({ color }: { color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Rect x={6} y={5} width={4} height={14} rx={1} fill={color} />
      <Rect x={14} y={5} width={4} height={14} rx={1} fill={color} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  player: { marginTop: 24 },
  playerRow: { flexDirection: "row", alignItems: "center", gap: 16 },
  playBtn: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  scrub: { flex: 1 },
  times: { flexDirection: "row", justifyContent: "space-between", marginTop: -2 },
  time: { fontFamily: fontFamilies.sansRegular, fontSize: 12, fontVariant: ["tabular-nums"] },
  playerNote: { fontFamily: fontFamilies.sansRegular, fontSize: 13, lineHeight: 19, marginTop: 12 },
  pressed: { opacity: 0.7 },
});
