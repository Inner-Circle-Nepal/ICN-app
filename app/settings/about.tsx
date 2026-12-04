import React, { useEffect, useRef, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import Constants from "expo-constants";
import { useTheme } from "@/hooks/useTheme";
import { queryClient } from "@/lib/query/queryClient";
import { site } from "@/constants/site";
import { Logo } from "@/components/Logo";
import { SettingsFrame } from "@/features/settings/SettingsFrame";
import { settingsStyles as styles } from "@/features/settings/styles";

/** Settings → About & standards: the masthead, contacts, version, cache. */
export default function AboutSettingsScreen() {
  const { palette } = useTheme();
  const [cacheCleared, setCacheCleared] = useState(false);
  const clearedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (clearedTimer.current) clearTimeout(clearedTimer.current);
    },
    [],
  );

  const handleClearCache = () => {
    queryClient.clear();
    setCacheCleared(true);
    if (clearedTimer.current) clearTimeout(clearedTimer.current);
    clearedTimer.current = setTimeout(() => setCacheCleared(false), 2500);
  };

  const appVersion = Constants.expoConfig?.version ?? "1.0.0";

  return (
    <SettingsFrame title="About & standards">
      <View
        style={[
          styles.aboutBlock,
          { borderBottomColor: palette.rule },
        ]}
      >
        <Logo size="lg" />
        <Text style={[styles.aboutText, { color: palette.ink2 }]}>
          {site.description}
        </Text>
        <Text style={[styles.aboutMeta, { color: palette.quiet }]}>
          {site.location} · {site.issn} · Version {appVersion}
        </Text>

        <View style={styles.linksRow}>
          <Pressable
            onPress={() => void Linking.openURL(site.url).catch(() => {})}
          >
            <Text style={[styles.extLink, { color: palette.ink }]}>
              icn.news ↗
            </Text>
          </Pressable>
          <Pressable
            onPress={() =>
              void Linking.openURL(`mailto:${site.contactEmail}`).catch(
                () => {},
              )
            }
          >
            <Text style={[styles.extLink, { color: palette.ink }]}>
              {site.contactEmail}
            </Text>
          </Pressable>
          <Pressable
            onPress={() =>
              void Linking.openURL(`mailto:${site.correctionsEmail}`).catch(
                () => {},
              )
            }
          >
            <Text style={[styles.extLink, { color: palette.ink }]}>
              {site.correctionsEmail}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Cache Maintenance */}
      <View style={styles.cacheRow}>
        <View style={styles.cacheTextCol}>
          <Text style={[styles.settingTitle, { color: palette.ink }]}>
            Network Cache
          </Text>
          <Text style={[styles.settingDesc, { color: palette.quiet }]}>
            Clear in-memory article and market data cache to force fresh
            fetches.
          </Text>
        </View>
        <Pressable
          onPress={handleClearCache}
          style={[styles.clearCacheBtn, { borderColor: palette.ink }]}
        >
          <Text style={[styles.clearCacheText, { color: palette.ink }]}>
            {cacheCleared ? "Cleared" : "Clear Cache"}
          </Text>
        </Pressable>
      </View>
    </SettingsFrame>
  );
}
