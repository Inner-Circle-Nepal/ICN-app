import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing } from "@/theme/tokens";

/**
 * The frame every Settings screen shares: a back bar with the screen's name
 * and a scrolling body. `fallback` is where Back goes when the screen was
 * opened from a link and has no history.
 */
export function SettingsFrame({
  title,
  fallback = "/settings",
  children,
}: {
  title: string;
  fallback?: Href;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { palette } = useTheme();
  return (
    <View style={[styles.screen, { backgroundColor: palette.paper }]}>
      <View style={[styles.bar, { borderBottomColor: palette.rule }]}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback))}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={10}
        >
          <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
            <Path
              d="M15 6l-6 6 6 6"
              stroke={palette.ink}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        </Pressable>
        <Text style={[styles.title, { color: palette.ink }]} accessibilityRole="header">
          {title}
        </Text>
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.gutter - 6,
    height: 56,
    borderBottomWidth: 1,
  },
  backBtn: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fontFamilies.serifMedium, fontSize: 19 },
  body: { paddingHorizontal: spacing.gutter, paddingTop: 6, paddingBottom: 48 },
});
