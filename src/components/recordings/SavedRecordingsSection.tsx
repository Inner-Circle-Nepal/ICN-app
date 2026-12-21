import { useCallback } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies } from "@/theme/tokens";
import { SectionRule } from "@/components/SectionRule";
import { RecordIcon } from "@/components/chautari/RoomIcons";
import { lengthLabel, recordedOn, recordingTitle } from "@/features/recordings/format";
import { sizeLabel, type SavedRecording } from "@/features/recordings/savedIndex";
import { checkSavedLinks, useSavedRecordings } from "@/features/recordings/savedRecordings";

/**
 * "Recordings on this phone", in the Saved tab under the stories (the user,
 * 2026-12-21). Each opens its own screen: the host's recording screen for
 * their own, the link's screen for a shared one; both play the saved file
 * offline. Coming into view checks the saved links, so a copy whose link was
 * turned off disappears (`checkSavedLinks`). Nothing shows while none are saved.
 */
export function SavedRecordingsSection() {
  const { list } = useSavedRecordings();

  useFocusEffect(
    useCallback(() => {
      void checkSavedLinks(Date.now());
    }, []),
  );

  if (list.length === 0) return null;
  return (
    <View style={styles.section}>
      <SectionRule title="Recordings on this phone" />
      {list.map((entry, i) => (
        <SavedRow key={entry.id} entry={entry} first={i === 0} />
      ))}
    </View>
  );
}

function SavedRow({ entry, first }: { entry: SavedRecording; first: boolean }) {
  const router = useRouter();
  const { palette } = useTheme();
  const who =
    entry.kind === "host"
      ? "Your recording"
      : entry.host
        ? `Hosted by ${entry.host.displayName?.trim() || `@${entry.host.username}`}`
        : null;
  const meta = [recordedOn(entry.recordedAt), lengthLabel(entry.durationMs), sizeLabel(entry.sizeBytes)]
    .filter(Boolean)
    .join(" · ");

  const open = () => {
    if (entry.kind === "host") router.push(`/recordings/${encodeURIComponent(entry.id)}`);
    else if (entry.token) router.push(`/recording/${encodeURIComponent(entry.token)}`);
  };

  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={[recordingTitle(entry), who, meta].filter(Boolean).join(". ")}
      style={({ pressed }) => [
        styles.row,
        !first && { borderTopWidth: 1, borderTopColor: palette.rule },
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.badge, { borderColor: palette.rule }]}>
        <RecordIcon color={palette.ink} recording={false} recordingColor={palette.red} />
      </View>
      <View style={styles.text}>
        <Text style={[styles.title, { color: palette.ink }]} numberOfLines={2}>
          {recordingTitle(entry)}
        </Text>
        {who ? <Text style={[styles.who, { color: palette.quiet }]}>{who}</Text> : null}
        {meta ? <Text style={[styles.meta, { color: palette.quiet }]}>{meta}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 28 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 16 },
  badge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  text: { flex: 1, minWidth: 0 },
  title: { fontFamily: fontFamilies.serifMedium, fontSize: 17, lineHeight: 22 },
  who: { fontFamily: fontFamilies.sansMedium, fontSize: 12, marginTop: 3 },
  meta: { fontFamily: fontFamilies.sansRegular, fontSize: 12, marginTop: 2 },
  pressed: { opacity: 0.7 },
});
