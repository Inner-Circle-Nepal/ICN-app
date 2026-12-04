import React, { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useTheme } from "@/hooks/useTheme";
import { getStoredEdition, setStoredEdition } from "@/lib/storage/preferences";
import { editions, hasMultipleEditions } from "@/constants/site";
import { clockIn } from "@/utils/format";
import { SettingsFrame } from "@/features/settings/SettingsFrame";
import { settingsStyles as styles } from "@/features/settings/styles";
import type { LanguagePreference, ThemePreference } from "@/types/domain";

/** Settings → Reading & appearance: theme, reading language, edition and clocks. */
export default function ReadingSettingsScreen() {
  const {
    palette,
    preference: themePreference,
    setThemePreference,
    language,
    setLanguage,
  } = useTheme();
  const [selectedEdition, setSelectedEdition] = useState<string>("usa");

  useEffect(() => {
    void getStoredEdition().then(setSelectedEdition);
  }, []);

  const handleSelectEdition = (slug: string) => {
    setSelectedEdition(slug);
    void setStoredEdition(slug);
  };

  const activeEditionObj = editions.find((e) => e.slug === selectedEdition) ?? editions[0];

  return (
    <SettingsFrame title="Reading & appearance">
      {/* Theme Selector */}
      <View
        style={[
          styles.settingBlock,
          { borderBottomColor: palette.rule },
        ]}
      >
        <Text style={[styles.settingTitle, { color: palette.ink }]}>
          Paper & Ink Theme
        </Text>
        <Text style={[styles.settingDesc, { color: palette.quiet }]}>
          Warm newsprint for daylight reading or low-glare broadsheet dark
          mode at night.
        </Text>
        <View style={styles.segmentedRow}>
          {(
            [
              { key: "system", label: "System" },
              { key: "light", label: "Newsprint" },
              { key: "dark", label: "Night Ink" },
            ] as { key: ThemePreference; label: string }[]
          ).map((opt) => {
            const active = themePreference === opt.key;
            return (
              <Pressable
                key={opt.key}
                onPress={() => setThemePreference(opt.key)}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                style={[
                  styles.segmentBtn,
                  {
                    borderColor: active ? palette.ink : palette.rule2,
                    backgroundColor: active
                      ? palette.ink
                      : "transparent",
                  },
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    {
                      color: active ? palette.paper : palette.ink,
                    },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Language Selector */}
      <View
        style={[
          styles.settingBlock,
          { borderBottomColor: palette.rule },
        ]}
      >
        <Text style={[styles.settingTitle, { color: palette.ink }]}>
          Primary Reading Language
        </Text>
        <Text style={[styles.settingDesc, { color: palette.quiet }]}>
          Displays Nepali (देवनागरी) headlines, section labels, and body copy
          whenever a bilingual translation is filed.
        </Text>
        <View style={styles.segmentedRow}>
          {(
            [
              { key: "en", label: "English (EN)" },
              { key: "ne", label: "नेपाली (NE)" },
            ] as { key: LanguagePreference; label: string }[]
          ).map((opt) => {
            const active = language === opt.key;
            return (
              <Pressable
                key={opt.key}
                onPress={() => setLanguage(opt.key)}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                style={[
                  styles.segmentBtn,
                  {
                    borderColor: active ? palette.ink : palette.rule2,
                    backgroundColor: active
                      ? palette.ink
                      : "transparent",
                  },
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    {
                      color: active ? palette.paper : palette.ink,
                    },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/*
        The edition picker shows only once there is more than one edition:
        a choice with one option can't be used (the website hides it too).
      */}
      {hasMultipleEditions ? (
        <>
      {/* Diaspora Edition & World Clocks */}
      <View style={styles.settingBlockNoBorder}>
        <View style={styles.clockHeaderRow}>
          <Text style={[styles.settingTitle, { color: palette.ink }]}>
            Diaspora Edition & Desk Clocks
          </Text>
          <Text style={[styles.clockReadout, { color: palette.quiet }]}>
            KTM {clockIn("Asia/Kathmandu")} ·{" "}
            {activeEditionObj.code}{" "}
            {clockIn(activeEditionObj.timezone)}
          </Text>
        </View>
        <Text style={[styles.settingDesc, { color: palette.quiet }]}>
          Select your primary diaspora hub for local time reference and
          regional dispatches.
        </Text>
        <View style={styles.editionChipsRow}>
          {editions.map((ed) => {
            const active = selectedEdition === ed.slug;
            return (
              <Pressable
                key={ed.slug}
                onPress={() => handleSelectEdition(ed.slug)}
                style={[
                  styles.editionChip,
                  {
                    borderColor: active ? palette.ink : palette.rule2,
                    backgroundColor: active
                      ? palette.paper2
                      : "transparent",
                  },
                ]}
              >
                <Text
                  style={[
                    styles.editionChipName,
                    {
                      color: palette.ink,
                      textDecorationLine: active ? "underline" : "none",
                    },
                  ]}
                >
                  {ed.name}
                </Text>
                <Text
                  style={[
                    styles.editionChipHub,
                    { color: palette.quiet },
                  ]}
                >
                  {ed.currency} · {ed.zones.length} timezones
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
        </>
      ) : null}
    </SettingsFrame>
  );
}
