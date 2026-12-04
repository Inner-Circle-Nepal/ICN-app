import React, { memo, startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTabReselectTop } from "@/lib/navigation/useTabReselectTop";
import {
  Animated,
  Easing,
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import Svg, { Circle, Path } from "react-native-svg";

import {
  useCategories,
  useInfiniteCategoryArticles,
  usePrefetchSections,
} from "@/features/categories/useCategories";
import { useTags } from "@/features/search/useSearch";
import { useForexRates, useNepseSnapshot } from "@/features/market/useMarket";
import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing, type ThemePalette } from "@/theme/tokens";
import Reanimated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated";
import { AppHeader } from "@/components/AppHeader";
import { onSectionRequest, takePendingSection } from "@/lib/navigation/openSection";
import { SectionRule } from "@/components/SectionRule";
import { ArticleCard } from "@/components/ArticleCard";
import { ForexWidget } from "@/components/ForexWidget";
import { NepseBoard } from "@/components/NepseBoard";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import type { ArticleCard as ArticleCardType } from "@/types/domain";

/**
 * Explore & Section Discovery Screen (`app/explore.tsx`).
 *
 * Provides:
 *   - Quick Search bar launcher
 *   - Section strip in the header to switch the story list below
 *   - Popular Topic Tags from the live `tags` table
 *   - Exchange rates line (opens the NRB converter); the NEPSE board in its section
 *   - Live infinite feed for the currently selected category
 */
export default function ExploreScreen() {
  const router = useRouter();
  const { palette } = useTheme();

  const categoriesQuery = useCategories();
  const tagsQuery = useTags();
  const forexQuery = useForexRates();
  const nepseQuery = useNepseSnapshot();

  // A section asked for before this tab first mounted (a story's section
  // label, a shared icn.news/<section> link), else Nepal.
  const [selectedSlug, setSelectedSlug] = useState<string>(
    () => takePendingSection() ?? "nepal",
  );
  const [showTools, setShowTools] = useState<"none" | "forex" | "nepse">(
    "none",
  );

  const articlesQuery = useInfiniteCategoryArticles(selectedSlug);

  const categories = categoriesQuery.data ?? [];
  // Every section's first page, fetched in the background once the list of
  // sections is known: switching sections is then instant.
  usePrefetchSections(categories.map((c) => c.slug));
  const activeCategory =
    categories.find((c) => c.slug === selectedSlug) ?? categories[0] ?? null;

  const articles = useMemo<ArticleCardType[]>(() => {
    const pages = articlesQuery.data?.pages ?? [];
    const seen = new Set<string>();
    const list: ArticleCardType[] = [];
    for (const page of pages) {
      for (const item of page) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          list.push(item);
        }
      }
    }
    return list;
  }, [articlesQuery.data?.pages]);

  /*
   * The list header is memoised as an element so it does not rebuild on every
   * parent render (e.g. when the infinite feed pushes a new page, which used
   * to churn every button, SVG icon, and nested view above the article list).
   * Scroll performance also improves: FlatList no longer sees a new
   * ListHeaderComponent reference between frames.
   */
  const listHeader = useMemo(
    () => (
      <ExploreListHeader
        palette={palette}
        showTools={showTools}
        setShowTools={setShowTools}
        forexData={forexQuery.data}
        nepseData={nepseQuery.data}
        selectedSlug={selectedSlug}
        activeCategoryName={activeCategory?.name ?? null}
      />
    ),
    [
      palette,
      showTools,
      forexQuery.data,
      nepseQuery.data,
      selectedSlug,
      activeCategory?.name,
    ],
  );

  const isRefreshing =
    articlesQuery.isRefetching && !articlesQuery.isFetchingNextPage;

  const handleRefresh = async () => {
    await Promise.all([
      categoriesQuery.refetch(),
      tagsQuery.refetch(),
      articlesQuery.refetch(),
    ]);
  };

  /* Tapping Explore again: back to the top, or refresh when already there. */
  const listRef = useRef<FlatList<ArticleCardType>>(null);

  /*
   * Switching sections: the stories fade out (quickly), the new section and
   * the jump to the top happen while they're invisible, and the new stories
   * fade in once rendered. Without this the list jumped to the top under the
   * old stories and then swapped them: two jolts. The chip itself changes at
   * once (AppHeader), and the list renders as a transition so it never holds
   * the tap back.
   */
  const storiesOpacity = useMemo(() => new Animated.Value(1), []);
  const showSection = useCallback(
    (slug: string) => {
      Animated.timing(storiesOpacity, {
        toValue: 0,
        duration: 90,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start(() => {
        listRef.current?.scrollToOffset({ offset: 0, animated: false });
        startTransition(() => setSelectedSlug(slug));
      });
    },
    [storiesOpacity],
  );
  // The new section has rendered: bring the stories back.
  useEffect(() => {
    Animated.timing(storiesOpacity, {
      toValue: 1,
      duration: 160,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [selectedSlug, storiesOpacity]);

  // Sections chosen elsewhere while this tab is mounted (see openSection.ts).
  useEffect(() => onSectionRequest(showSection), [showSection]);
  const onScroll = useTabReselectTop(
    "/explore",
    () => listRef.current?.scrollToOffset({ offset: 0, animated: true }),
    () => void handleRefresh(),
  );

  return (
    <View style={[styles.screen, { backgroundColor: palette.paper }]}>
      <AppHeader
        categories={categories}
        activeCategorySlug={selectedSlug}
        onSelectCategory={(slug) => {
          if (slug === selectedSlug) return;
          showSection(slug);
        }}
        showSearch={false}
      />

      <Reanimated.FlatList
        ref={listRef}
        itemLayoutAnimation={LinearTransition.duration(TOGGLE_MS)}
        onScroll={onScroll}
        scrollEventThrottle={64}
        data={articles}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={palette.ink}
          />
        }
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (articlesQuery.hasNextPage && !articlesQuery.isFetchingNextPage) {
            void articlesQuery.fetchNextPage();
          }
        }}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          articlesQuery.isLoading ? (
            <View style={styles.loaderWrap}>
              <ActivityIndicator color={palette.ink} />
            </View>
          ) : articlesQuery.isError ? (
            // Failed, not empty: "No stories yet" would be untrue offline.
            <ErrorState
              title="Unable to load this section"
              message="Please check your connection and try again."
              onRetry={() => void articlesQuery.refetch()}
            />
          ) : (
            <EmptyState
              kicker={
                activeCategory?.is_locked
                  ? "Section · Restricted"
                  : "No dispatches"
              }
              title={
                activeCategory?.is_locked
                  ? "Awaiting editorial release."
                  : `No stories in ${activeCategory?.name ?? selectedSlug} yet`
              }
              description={
                activeCategory?.description ??
                "Choose another section above, or search the archive."
              }
            />
          )
        }
        renderItem={({ item, index }) => (
          <Animated.View
            style={[
              { opacity: storiesOpacity },
              styles.storyRow,
              index > 0 && {
                borderTopWidth: 1,
                borderTopColor: palette.rule,
              },
            ]}
          >
            <ArticleCard article={item} />
          </Animated.View>
        )}
        ListFooterComponent={
          <View>
            {articlesQuery.isFetchingNextPage ? (
              <View style={styles.loaderWrap}>
                <ActivityIndicator color={palette.ink} />
              </View>
            ) : null}

            {/* Topic Tags, at the foot of the page below the section's stories */}
            {tagsQuery.data && tagsQuery.data.length > 0 ? (
              <View style={styles.tagsSection}>
                <SectionRule title="Topics in the news" />
                <View style={styles.tagsRow}>
                  {tagsQuery.data.map((t) => (
                    <Pressable
                      key={t.slug}
                      onPress={() =>
                        router.push({
                          pathname: "/search",
                          params: { tag: t.slug },
                        })
                      }
                      style={[styles.tagChip, { borderColor: palette.rule2 }]}
                    >
                      <Text style={[styles.tagText, { color: palette.ink }]}>
                        #{t.name}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        }
      />
    </View>
  );
}

/** How long the exchange-rate converter takes to open or close. */
const TOGGLE_MS = 240;

/* -------------------------------------------------------------------------- */

type ShowTools = "none" | "forex" | "nepse";
type ForexData = React.ComponentProps<typeof ForexWidget>["rates"];
type NepseData = React.ComponentProps<typeof NepseBoard>["snapshot"];

interface ExploreListHeaderProps {
  palette: ThemePalette;
  showTools: ShowTools;
  setShowTools: (v: ShowTools) => void;
  forexData: ForexData | undefined;
  nepseData: NepseData | undefined;
  selectedSlug: string;
  activeCategoryName: string | null;
}

/**
 * The static-ish top of the Explore screen: discovery kicker, search
 * launcher, forex / NEPSE tool toggles, section rule, and the inline NEPSE
 * board for the NEPSE desk. Everything above the article list.
 *
 * Memoised because its only legitimate reasons to re-render are theme,
 * tool-toggle, forex/nepse data, and the current section — not the arrival
 * of a new infinite-feed page, which is the parent's most frequent update.
 */
const ExploreListHeader = memo(function ExploreListHeader({
  palette,
  showTools,
  setShowTools,
  forexData,
  nepseData,
  selectedSlug,
  activeCategoryName,
}: ExploreListHeaderProps) {
  const router = useRouter();
  return (
    <View style={styles.headerContainer}>
      {/* Search: a slim field at the top, as on other apps' explore tabs. */}
      <Pressable
        onPress={() => router.push("/search")}
        accessibilityRole="search"
        accessibilityLabel="Search stories, reporters and topics"
        style={({ pressed }) => [
          styles.searchLauncher,
          { borderColor: palette.rule2, backgroundColor: palette.paper2 },
          pressed && styles.pressed,
        ]}
      >
        <Svg width={15} height={15} viewBox="0 0 24 24" fill="none">
          <Circle cx={11} cy={11} r={7} stroke={palette.quiet} strokeWidth={1.6} />
          <Path d="m16.5 16.5 4.5 4.5" stroke={palette.quiet} strokeWidth={1.6} strokeLinecap="round" />
        </Svg>
        <Text style={[styles.searchPlaceholder, { color: palette.quiet }]}>
          Search stories and topics
        </Text>
      </Pressable>

      {/* Exchange rates: one line with today's dollar rate, opening the
          converter in place. NEPSE has its own section, where its board shows
          by itself. */}
      <ExchangeRatesLine
        palette={palette}
        rates={forexData}
        open={showTools === "forex"}
        onToggle={() => setShowTools(showTools === "forex" ? "none" : "forex")}
      />
      {/*
        Reanimated, on the native side: the converter fades in and out while
        the stories below slide to their new place (the list's
        itemLayoutAnimation). Animating the height from JavaScript re-laid out
        the list every frame and stuttered; core LayoutAnimation does nothing
        on Android's new renderer.
      */}
      {showTools === "forex" && forexData ? (
        <Reanimated.View
          entering={FadeIn.duration(TOGGLE_MS)}
          exiting={FadeOut.duration(TOGGLE_MS - 60)}
          style={styles.toolPanel}
        >
          <ForexWidget rates={forexData} />
        </Reanimated.View>
      ) : null}

      {/* The selected chip names the section; no heading repeats it here. */}
      <View style={[styles.feedDivider, { borderBottomColor: palette.rule }]} />

      {/* Show NEPSE Board automatically when NEPSE desk is selected */}
      {selectedSlug === "nepse" && nepseData ? (
        <View style={styles.nepseInline}>
          <NepseBoard snapshot={nepseData} />
        </View>
      ) : null}
    </View>
  );
});

/**
 * "Exchange rates  $1 = रू 136.40  ⌄": what the converter is for, the number
 * most readers come for (the US dollar, Nepal Rastra Bank's buying rate), and
 * a chevron that opens the converter below it.
 */
function ExchangeRatesLine({
  palette,
  rates,
  open,
  onToggle,
}: {
  palette: ThemePalette;
  rates: ForexData | undefined;
  open: boolean;
  onToggle: () => void;
}) {
  const usd = rates?.find((r) => r.code === "USD");
  const perDollar = usd ? usd.buy / (usd.unit || 1) : null;
  const preview = perDollar ? `$1 = रू ${perDollar.toFixed(2)}` : null;
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityLabel={
        `Exchange rates${perDollar ? `, one US dollar is ${perDollar.toFixed(2)} rupees` : ""}. ` +
        (open ? "Hide the converter" : "Show the converter")
      }
      accessibilityState={{ expanded: open }}
      style={({ pressed }) => [styles.forexLine, pressed && styles.pressed]}
      hitSlop={6}
    >
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Path
          d="M4 8h14m0 0-3.5-3.5M18 8l-3.5 3.5M20 16H6m0 0 3.5-3.5M6 16l3.5 3.5"
          stroke={palette.ink}
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
      <Text style={[styles.forexText, { color: palette.ink }]}>Exchange rates</Text>
      {preview ? (
        <Text style={[styles.forexPreview, { color: palette.quiet }]} numberOfLines={1}>
          {preview}
        </Text>
      ) : (
        <View style={styles.forexSpacer} />
      )}
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Path
          d={open ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"}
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
  feedDivider: { borderBottomWidth: 1, marginTop: 10 },
  screen: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: spacing.gutter,
    paddingBottom: 40,
  },
  headerContainer: {
    paddingTop: 18,
  },
  pressed: { opacity: 0.7 },
  forexLine: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 40,
  },
  forexText: { fontFamily: fontFamilies.sansMedium, fontSize: 13.5, letterSpacing: 0.2 },
  forexPreview: {
    flex: 1,
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13.5,
    fontVariant: ["tabular-nums"],
  },
  forexSpacer: { flex: 1 },
  searchLauncher: {
    marginTop: 0,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  searchPlaceholder: {
    fontFamily: fontFamilies.serifRegular,
    fontSize: 15.5,
  },
  toolPanel: {
    marginTop: 14,
  },
  tagsSection: {
    marginTop: 24,
  },
  tagsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  tagChip: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  tagText: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 12,
  },
  feedHeader: {
    marginTop: 28,
  },
  nepseInline: {
    marginBottom: 20,
  },
  storyRow: {
    paddingVertical: 18,
  },
  loaderWrap: {
    paddingVertical: 28,
    alignItems: "center",
  },
});
