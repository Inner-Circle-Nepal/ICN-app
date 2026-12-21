import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies } from "@/theme/tokens";
import { useBookmarks } from "@/features/bookmarks/BookmarksContext";
import { ArticleCard } from "@/components/ArticleCard";
import { ConfirmSheet, type ConfirmRequest } from "@/components/ConfirmSheet";
import { SavedRecordingsSection } from "@/components/recordings/SavedRecordingsSection";

/**
 * Saved, in the You tab (it was a tab of its own until 2026-12-21): stories
 * bookmarked on this phone, then recordings saved on it. Both live on the
 * phone, so this works signed out too.
 */
export function SavedSection() {
  const router = useRouter();
  const { palette } = useTheme();
  const { bookmarkedCards, hydrated, clearAllBookmarks } = useBookmarks();
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const askClear = () =>
    setConfirm({
      title: "Clear your saved stories?",
      message: "They're removed from this phone. Saved recordings stay.",
      confirmLabel: "Clear",
      cancelLabel: "Keep them",
      destructive: true,
      onConfirm: () => clearAllBookmarks(),
    });

  return (
    <View>
      <View style={styles.head}>
        <Text style={[styles.count, { color: palette.quiet }]}>
          {bookmarkedCards.length === 1 ? "1 story" : `${bookmarkedCards.length} stories`} · kept on this phone
        </Text>
        {bookmarkedCards.length > 0 ? (
          <Pressable onPress={askClear} hitSlop={8} accessibilityRole="button">
            <Text style={[styles.clear, { color: palette.quiet }]}>Clear</Text>
          </Pressable>
        ) : null}
      </View>

      {hydrated && bookmarkedCards.length === 0 ? (
        <View style={styles.empty}>
          <Text style={[styles.emptyTitle, { color: palette.ink }]}>No saved stories yet</Text>
          <Text style={[styles.emptyText, { color: palette.quiet }]}>
            Tap the bookmark on any story to keep it here for later.
          </Text>
          <Pressable onPress={() => router.navigate("/")} accessibilityRole="button" hitSlop={8}>
            <Text style={[styles.link, { color: palette.ink }]}>Browse today&apos;s front page</Text>
          </Pressable>
        </View>
      ) : null}

      {bookmarkedCards.map((item, index) => (
        <View
          key={item.slug}
          style={[styles.story, index > 0 && { borderTopWidth: 1, borderTopColor: palette.rule }]}
        >
          <ArticleCard article={item} />
        </View>
      ))}

      <SavedRecordingsSection />
      <ConfirmSheet request={confirm} onClose={() => setConfirm(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingTop: 14 },
  count: { fontFamily: fontFamilies.sansRegular, fontSize: 12 },
  clear: { fontFamily: fontFamilies.sansMedium, fontSize: 12, textDecorationLine: "underline" },
  empty: { alignItems: "center", paddingVertical: 32 },
  emptyTitle: { fontFamily: fontFamilies.serifMedium, fontSize: 19 },
  emptyText: { fontFamily: fontFamilies.sansRegular, fontSize: 14, lineHeight: 20, marginTop: 6, textAlign: "center" },
  link: { fontFamily: fontFamilies.sansMedium, fontSize: 13, marginTop: 14, textDecorationLine: "underline" },
  story: { paddingVertical: 18 },
});
