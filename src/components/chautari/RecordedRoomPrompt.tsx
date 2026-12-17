import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing } from "@/theme/tokens";
import { RecordIcon } from "./RoomIcons";

/**
 * Shown before entering a room that is being recorded: join, or not now.
 * Nothing has connected yet, so "Not now" leaves no trace in the room. Same
 * layout as AskToJoin, so it sits where the other questions at the door do.
 */
export function RecordedRoomPrompt({ onJoin, onDecline }: { onJoin: () => void; onDecline: () => void }) {
  const { palette } = useTheme();
  return (
    <View style={styles.container}>
      <View style={[styles.icon, { borderColor: palette.ink }]}>
        <RecordIcon color={palette.ink} recordingColor={palette.red} size={24} recording />
      </View>
      <Text style={[styles.kicker, { color: palette.red }]}>Being recorded</Text>
      <Text style={[styles.title, { color: palette.ink }]} accessibilityRole="header">
        This room is being recorded
      </Text>
      <Text style={[styles.description, { color: palette.quiet }]}>
        The recording has the voices of people on stage, and the host can share it. If you only
        listen, you won&apos;t be heard in it.
      </Text>
      <View style={styles.row}>
        <Pressable
          onPress={onJoin}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: palette.ink, borderColor: palette.ink },
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.buttonText, { color: palette.paper }]}>Join room</Text>
        </Pressable>
        <Pressable
          onPress={onDecline}
          accessibilityRole="button"
          style={({ pressed }) => [styles.button, { borderColor: palette.rule2 }, pressed && styles.pressed]}
        >
          <Text style={[styles.buttonText, { color: palette.ink }]}>Not now</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: spacing.gutter, paddingVertical: 48, alignItems: "flex-start" },
  icon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },
  kicker: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 11,
    letterSpacing: 1.55,
    textTransform: "uppercase",
  },
  title: {
    fontFamily: fontFamilies.serifLight,
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: -0.5,
    marginTop: 10,
  },
  description: { fontFamily: fontFamilies.serifRegular, fontSize: 16.5, lineHeight: 25, marginTop: 12 },
  row: { flexDirection: "row", gap: 10, marginTop: 22 },
  button: {
    minHeight: 44,
    minWidth: 120,
    borderWidth: 1,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 11.5,
    letterSpacing: 1.5,
    textTransform: "uppercase",
  },
  pressed: { opacity: 0.8 },
});
