import React, { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies } from "@/theme/tokens";
import { ErrorMessage } from "@/components/ErrorMessage";
import { useInActiveRoom } from "@/features/chautari/ActiveRoom";
import {
  canPlayRecordings,
  playRecording,
  seekRecording,
  toggleRecording,
  useNowPlaying,
  type NowPlayingItem,
} from "@/features/recordings/nowPlaying";
import { clockTime } from "@/features/recordings/format";

import { Scrubber } from "./Scrubber";

/**
 * Play / pause and a scrubber for one recording, on the host's recording
 * screen and the shared-link screen. It drives the app's one player
 * (`nowPlaying.ts`), so the audio carries on when the screen is left, in
 * another app and on the lock screen; this recording shows its progress
 * here whenever it is the one loaded. Pressing Play loads it, replacing any
 * other. Off while a Chautari room is up (the two would play at once).
 *
 * `item` is null while there is nothing to play from (offline and not saved).
 */
export function RecordingPlayer({ item, durationMs }: { item: NowPlayingItem | null; durationMs: number | null }) {
  const { palette } = useTheme();
  const inRoom = useInActiveRoom();
  const now = useNowPlaying();
  const [dragAt, setDragAt] = useState<number | null>(null);

  const current = !!item && now.item?.id === item.id;
  const available = canPlayRecordings();
  const ready = current ? now.phase === "ready" : !!item;
  const enabled = available && ready && !inRoom;
  const loading = current && (now.phase === "loading" || now.buffering) && !inRoom;
  const failed = current && now.phase === "failed";

  // The file's own length once loaded; the server's until then.
  const duration = current && now.duration > 0 ? now.duration : (durationMs ?? 0) / 1000;
  const position = current ? now.position : 0;

  const press = () => {
    if (!item) return;
    if (current && now.phase === "ready") toggleRecording();
    else playRecording(item);
  };

  return (
    <View style={styles.player}>
      <View style={styles.playerRow}>
        <Pressable
          onPress={press}
          disabled={!enabled && !failed}
          accessibilityRole="button"
          accessibilityLabel={current && now.playing ? "Pause" : "Play"}
          accessibilityState={{ disabled: !enabled, busy: loading }}
          style={({ pressed }) => [
            styles.playBtn,
            { backgroundColor: palette.ink, opacity: enabled || failed ? 1 : 0.35 },
            pressed && styles.pressed,
          ]}
        >
          {loading ? (
            <ActivityIndicator color={palette.paper} />
          ) : current && now.playing ? (
            <PauseIcon color={palette.paper} />
          ) : (
            <PlayIcon color={palette.paper} />
          )}
        </Pressable>
        <View style={styles.scrub}>
          <Scrubber
            position={position}
            duration={current && now.phase === "ready" ? duration : 0}
            disabled={!current || !enabled}
            onSeek={seekRecording}
            onDragging={setDragAt}
          />
          <View style={styles.times}>
            <Text style={[styles.time, { color: palette.quiet }]}>{clockTime(dragAt ?? position)}</Text>
            <Text style={[styles.time, { color: palette.quiet }]}>{clockTime(duration)}</Text>
          </View>
        </View>
      </View>
      {inRoom ? (
        <Text style={[styles.playerNote, { color: palette.quiet }]}>
          You&apos;re in a Chautari room. Leave it to play this recording.
        </Text>
      ) : failed ? (
        <ErrorMessage compact message="The audio couldn't be loaded. Check your connection, then press play to try again." />
      ) : !available ? (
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
