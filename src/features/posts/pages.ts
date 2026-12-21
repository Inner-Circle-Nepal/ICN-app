import type { PostView } from "@/lib/api/posts";

/** Every post across the loaded pages, without repeats (a post can move between pages). */
export function flattenPosts(pages: ({ posts?: PostView[] } | null)[] | undefined): PostView[] {
  const seen = new Set<string>();
  const out: PostView[] = [];
  for (const page of pages ?? []) {
    for (const p of page?.posts ?? []) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      out.push(p);
    }
  }
  return out;
}
