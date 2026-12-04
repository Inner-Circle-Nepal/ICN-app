import { useEffect } from "react";
import {
  infiniteQueryOptions,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  countArticlesByCategory,
  getArticlesByCategory,
  getCategories,
  getCategoryBySlug,
} from "@/lib/api/queries";
import { PAGE_SIZE } from "@/constants/config";
import type { ArticleCard } from "@/types/domain";

export function useCategories() {
  return useQuery({
    queryKey: ["categories"],
    queryFn: getCategories,
    staleTime: 5 * 60 * 1000,
  });
}

export function useCategoryBySlug(slug: string) {
  return useQuery({
    queryKey: ["category", slug],
    queryFn: () => getCategoryBySlug(slug),
    enabled: Boolean(slug),
  });
}

export function useCategoryCount(slug: string) {
  return useQuery({
    queryKey: ["category-count", slug],
    queryFn: () => countArticlesByCategory(slug),
    enabled: Boolean(slug),
  });
}

/**
 * A section's stories change a few times a day; switching between sections
 * and back within this long shows the list from memory without asking again.
 * Pull to refresh still fetches.
 */
const SECTION_FRESH_MS = 2 * 60 * 1000;

function categoryArticlesOptions(slug: string, pageSize: number) {
  return infiniteQueryOptions({
    queryKey: ["category-articles", slug, pageSize],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => getArticlesByCategory(slug, pageSize, pageParam),
    getNextPageParam: (lastPage: ArticleCard[], allPages: ArticleCard[][]) => {
      if (lastPage.length < pageSize) return undefined;
      return allPages.reduce((sum, page) => sum + page.length, 0);
    },
    staleTime: SECTION_FRESH_MS,
  });
}

export function useInfiniteCategoryArticles(slug: string, pageSize = PAGE_SIZE) {
  return useInfiniteQuery({ ...categoryArticlesOptions(slug, pageSize), enabled: Boolean(slug) });
}

/**
 * Loads the first page of every section in the background (in parallel, one
 * small request each), so a tap on a section chip shows its stories at once
 * instead of a spinner. Sections already in memory and fresh are skipped.
 */
export function usePrefetchSections(slugs: string[], pageSize = PAGE_SIZE) {
  const queryClient = useQueryClient();
  const key = slugs.join(",");
  useEffect(() => {
    if (!key) return;
    for (const slug of key.split(",")) {
      void queryClient.prefetchInfiniteQuery(categoryArticlesOptions(slug, pageSize));
    }
  }, [key, pageSize, queryClient]);
}
