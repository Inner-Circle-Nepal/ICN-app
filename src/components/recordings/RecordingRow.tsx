import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies } from "@/theme/tokens";
import type { MyRecording } from "@/lib/api/readerProfile";
import {
  audienceLabel,
  deletedLabel,
  expiresSoon,
  expiryLabel,
  isSaving,
  lengthLabel,
  recordedOn,
  recordingTitle,
} from "@/features/recordings/format";

/**
 * One of the host's recordings in a list (Your recordings, and the
 * Recordings section of the You tab): title, date and length, and who can
 * hear it or what became of it.
 */
export function RecordingRow({ rec, now, onOpen }: { rec: MyRecording; now: number; onOpen: () => void }) {
  const { palette } = useTheme();
  const saving = isSaving(rec);
  const meta = [recordedOn(rec.recordedAt), lengthLabel(rec.durationMs)].filter(Boolean).join(" · ");
  const expiry = expiryLabel(rec.expiresAt, now);
  const soon = expiresSoon(rec.expiresAt, now);

  let state: React.ReactNode;
  if (rec.deleted) {
    state = <Text style={[styles.state, { color: palette.quiet }]}>{deletedLabel(rec.deletedReason)}</Text>;
  } else if (rec.status === "failed") {
    state = (
      <Text style={[styles.state, { color: palette.red }]}>The recording couldn&apos;t be saved</Text>
    );
  } else if (saving) {
    state = (
      <View style={styles.savingRow}>
        <ActivityIndicator size="small" color={palette.quiet} />
        <Text style={[styles.state, styles.flush, { color: palette.quiet }]}>
          {rec.status === "active" ? "Recording now" : "Saving…"}
        </Text>
      </View>
    );
  } else {
    state = (
      <Text style={[styles.state, { color: palette.ink2 }]}>
        {audienceLabel(rec)}
        {expiry ? (
          <Text style={{ color: soon ? palette.red : palette.quiet }}>
            {` · deleted ${expiry}`}
          </Text>
        ) : null}
      </Text>
    );
  }

  const title = recordingTitle(rec);
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${meta}`}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: palette.rule },
        rec.deleted && styles.gone,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.text}>
        <Text style={[styles.name, { color: palette.ink }]} numberOfLines={2}>
          {title}
        </Text>
        {meta ? <Text style={[styles.meta, { color: palette.quiet }]}>{meta}</Text> : null}
        {state}
      </View>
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

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  text: { flex: 1, minWidth: 0 },
  name: { fontFamily: fontFamilies.serifMedium, fontSize: 17, lineHeight: 22 },
  meta: { fontFamily: fontFamilies.sansRegular, fontSize: 12, marginTop: 3 },
  state: { fontFamily: fontFamilies.sansMedium, fontSize: 12, marginTop: 4 },
  savingRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  flush: { marginTop: 0 },
  gone: { opacity: 0.55 },
  pressed: { opacity: 0.7 },
});
