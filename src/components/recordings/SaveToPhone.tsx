import React, { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies } from "@/theme/tokens";
import { ConfirmSheet, type ConfirmRequest } from "@/components/ConfirmSheet";
import { ErrorMessage } from "@/components/ErrorMessage";
import { useToast } from "@/components/Toast";
import { sizeLabel, type SaveRequest } from "@/features/recordings/savedIndex";
import {
  cancelSaving,
  canSaveRecordings,
  removeSavedRecording,
  saveRecording,
  useSavedRecording,
} from "@/features/recordings/savedRecordings";

/**
 * Save a recording to the phone, to play without a connection; then the
 * saved state and Remove from phone. The state shows on the row itself:
 * an arrow, then the download's progress (tap to stop), then a check.
 *
 * `audioUrl` is the 6-hour signed link (null offline: then it can't save).
 * `canFetchAgain` is false once the server copy is gone, so removing asks
 * first: the phone's copy is the last one.
 */
export function SaveToPhone({
  meta,
  audioUrl,
  sizeHint,
  canFetchAgain,
}: {
  meta: SaveRequest;
  audioUrl: string | null;
  sizeHint?: number | null;
  canFetchAgain: boolean;
}) {
  const { palette } = useTheme();
  const toast = useToast();
  const { hydrated, saved, saving } = useSavedRecording(meta.id);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  if (!canSaveRecordings() || !hydrated) return null;

  const save = async () => {
    if (!audioUrl) return;
    setError(null);
    try {
      await saveRecording(meta, audioUrl);
      toast.show({ icon: "check", message: "Saved on this phone." });
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
      setError("It couldn't be saved. Check your connection and space on the phone, then try again.");
    }
  };

  const remove = async () => {
    await removeSavedRecording(meta.id);
    toast.show({ icon: "check", message: "Removed from this phone." });
  };

  const askRemove = () => {
    if (canFetchAgain) {
      void remove();
      return;
    }
    setConfirm({
      title: "Remove it from this phone?",
      message: "This is the only copy left. Once removed, it can't be played again.",
      confirmLabel: "Remove",
      cancelLabel: "Keep it",
      destructive: true,
      onConfirm: remove,
    });
  };

  let row: React.ReactNode;
  if (saved) {
    const size = sizeLabel(saved.sizeBytes);
    row = (
      <>
        <View style={[styles.row, { borderBottomColor: palette.rule }]} accessible accessibilityLabel="Saved on this phone">
          <View style={styles.text}>
            <Text style={[styles.title, { color: palette.ink }]}>Saved on this phone</Text>
            <Text style={[styles.detail, { color: palette.quiet }]}>
              {["Plays without a connection", size].filter(Boolean).join(" · ")}
            </Text>
          </View>
          <CheckIcon color={palette.ink} />
        </View>
        <Pressable
          onPress={askRemove}
          accessibilityRole="button"
          style={({ pressed }) => [styles.row, { borderBottomColor: palette.rule }, pressed && styles.pressed]}
        >
          <View style={styles.text}>
            <Text style={[styles.title, { color: palette.ink }]}>Remove from phone</Text>
          </View>
        </Pressable>
      </>
    );
  } else if (saving) {
    const pct = saving.progress === null ? null : Math.round(saving.progress * 100);
    row = (
      <Pressable
        onPress={() => cancelSaving(meta.id)}
        accessibilityRole="button"
        accessibilityLabel={`Saving to phone${pct === null ? "" : `, ${pct} percent`}. Stop`}
        accessibilityState={{ busy: true }}
        style={({ pressed }) => [styles.row, { borderBottomColor: palette.rule }, pressed && styles.pressed]}
      >
        <View style={styles.text}>
          <Text style={[styles.title, { color: palette.ink }]}>
            {pct === null ? "Saving to phone…" : `Saving to phone… ${pct}%`}
          </Text>
          <View style={[styles.track, { backgroundColor: palette.rule }]}>
            {saving.progress !== null ? (
              <View style={[styles.fill, { backgroundColor: palette.ink, width: `${pct}%` }]} />
            ) : null}
          </View>
          <Text style={[styles.detail, { color: palette.quiet }]}>Tap to stop.</Text>
        </View>
        <ActivityIndicator size="small" color={palette.quiet} />
      </Pressable>
    );
  } else {
    const size = sizeLabel(sizeHint ?? 0);
    row = (
      <Pressable
        onPress={() => void save()}
        disabled={!audioUrl}
        accessibilityRole="button"
        accessibilityState={{ disabled: !audioUrl }}
        style={({ pressed }) => [
          styles.row,
          { borderBottomColor: palette.rule, opacity: audioUrl ? 1 : 0.5 },
          pressed && styles.pressed,
        ]}
      >
        <View style={styles.text}>
          <Text style={[styles.title, { color: palette.ink }]}>Save to phone</Text>
          <Text style={[styles.detail, { color: palette.quiet }]}>
            {audioUrl
              ? ["Listen without a connection", size].filter(Boolean).join(" · ")
              : "Connect to the internet to save it."}
          </Text>
        </View>
        <DownloadIcon color={palette.ink} />
      </Pressable>
    );
  }

  return (
    <View>
      {row}
      {error ? (
        <ErrorMessage compact message={error} onDismiss={() => setError(null)} style={styles.error} />
      ) : null}
      <ConfirmSheet request={confirm} onClose={() => setConfirm(null)} />
    </View>
  );
}

function DownloadIcon({ color }: { color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CheckIcon({ color }: { color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path d="M5 12.5l4.5 4.5L19 7.5" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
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
  title: { fontFamily: fontFamilies.sansMedium, fontSize: 15 },
  detail: { fontFamily: fontFamilies.sansRegular, fontSize: 12, lineHeight: 17, marginTop: 2 },
  track: { height: 3, borderRadius: 1.5, marginTop: 8, overflow: "hidden" },
  fill: { height: 3 },
  error: { marginTop: 8 },
  pressed: { opacity: 0.7 },
});
