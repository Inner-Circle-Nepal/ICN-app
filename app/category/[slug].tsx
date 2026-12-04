import React, { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTheme } from "@/hooks/useTheme";
import { useOpenSection } from "@/lib/navigation/useOpenSection";

/**
 * `/category/<slug>`: no longer a page of its own. Sections are read in the
 * Newsroom tab, so this route (still reached by shared icn.news/<section>
 * links and notification paths through `deepLinks.ts`) hands the section to
 * the Newsroom and replaces itself with it. The separate page duplicated the
 * Newsroom, had no way back, and opened a new screen per section.
 */
export default function CategoryRedirect() {
  const { palette } = useTheme();
  const params = useLocalSearchParams<{ slug?: string | string[] }>();
  const raw = Array.isArray(params.slug) ? params.slug[0] : params.slug;
  const slug = raw ? decodeURIComponent(raw) : "";
  const openSection = useOpenSection();

  useEffect(() => {
    openSection(slug || "nepal", { replace: true });
  }, [openSection, slug]);

  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: palette.paper }}>
      <ActivityIndicator color={palette.ink} />
    </View>
  );
}
