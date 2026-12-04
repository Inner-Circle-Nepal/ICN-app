import React, { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useOpenSection } from "@/lib/navigation/useOpenSection";
import Svg, { Circle, Path } from "react-native-svg";
import type { Category } from "@/types/domain";
import { useTheme } from "@/hooks/useTheme";
import { spacing } from "@/theme/tokens";
import { Logo } from "./Logo";
import { CategoryChip } from "./CategoryChip";

/**
 * Editorial Masthead (`AppHeader`).
 *
 * Mirrors `site/src/components/layout/Header.tsx`:
 *   - Top masthead row: ICN Logo, then Search. The reader's account is the
 *     You tab.
 *     The EN/नेपाली switch lives in Settings ("Primary Reading Language").
 *   - Optional horizontally scrolling section strip separated by 1px rules
 */

interface AppHeaderProps {
  categories?: Category[];
  activeCategorySlug?: string;
  onSelectCategory?: (slug: string) => void;
  showSectionBar?: boolean;
  /** Off on screens that already have their own search box (Newsroom). */
  showSearch?: boolean;
}

export function AppHeader({
  categories = [],
  activeCategorySlug,
  onSelectCategory,
  showSectionBar = true,
  showSearch = true,
}: AppHeaderProps) {
  const router = useRouter();
  const { palette } = useTheme();

  return (
    <View style={[styles.wrapper, { backgroundColor: palette.paper }]}>
      <View
        style={[
          styles.mastheadRow,
          { borderBottomColor: palette.rule },
        ]}
      >
        <Pressable
          onPress={() => router.navigate("/")}
          accessibilityRole="link"
          accessibilityLabel="Inner Circle Nepal — Home"
        >
          <Logo size="sm" />
        </Pressable>

        <View style={styles.rightActions}>
          {showSearch ? (
            <Pressable
              onPress={() => router.push("/search")}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Search articles"
              style={styles.iconBtn}
            >
              <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
                <Circle cx={11} cy={11} r={7} stroke={palette.ink} strokeWidth={1.8} />
                <Path
                  d="m16.5 16.5 4.5 4.5"
                  stroke={palette.ink}
                  strokeWidth={1.8}
                  strokeLinecap="round"
                />
              </Svg>
            </Pressable>
          ) : null}

        </View>
      </View>

      {showSectionBar && categories.length > 0 ? (
        <View
          style={[
            styles.sectionBar,
            { borderBottomColor: palette.rule },
          ]}
        >
          <SectionStrip
            categories={categories}
            activeCategorySlug={activeCategorySlug}
            onSelectCategory={onSelectCategory}
          />
        </View>
      ) : null}
    </View>
  );
}

/**
 * The section chips. The tapped chip shows as selected in the same frame as
 * the tap: the strip keeps the tap in its own state and draws from it until
 * the screen's `activeCategorySlug` catches up. Without this the highlight
 * waited for the whole screen to re-render with the new section's stories
 * (the same reason BottomNav keeps a pending tab).
 */
function SectionStrip({
  categories,
  activeCategorySlug,
  onSelectCategory,
}: {
  categories: Category[];
  activeCategorySlug?: string;
  onSelectCategory?: (slug: string) => void;
}) {
  const openSection = useOpenSection();
  // The tap, and what the screen showed when it happened. Drawn only until
  // the screen moves on (to that section, or to one chosen elsewhere, e.g. a
  // story's section label), so an old tap never overrides a newer choice.
  const [pending, setPending] = useState<{ slug: string; from?: string } | null>(null);
  const shownSlug =
    pending && pending.from === activeCategorySlug ? pending.slug : activeCategorySlug;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.sectionScrollContent}
    >
      {categories.map((cat) => (
        <CategoryChip
          key={cat.slug}
          name={cat.name}
          nameNe={cat.name_ne}
          active={shownSlug === cat.slug}
          onPress={() => {
            if (onSelectCategory) {
              setPending({ slug: cat.slug, from: activeCategorySlug });
              onSelectCategory(cat.slug);
            } else {
              openSection(cat.slug);
            }
          }}
        />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: "100%",
  },
  mastheadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.gutter,
    height: 56,
    borderBottomWidth: 1,
  },
  rightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 18,
  },
  iconBtn: {
    padding: 4,
  },
  sectionBar: {
    borderBottomWidth: 1,
  },
  sectionScrollContent: {
    paddingHorizontal: spacing.gutter,
    alignItems: "center",
  },
});
