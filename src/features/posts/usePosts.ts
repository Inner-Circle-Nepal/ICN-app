import { useAuth } from "@clerk/expo";
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";

import {
  createPost,
  deletePost,
  getFeed,
  getProfilePosts,
  type FeedPage,
  type NewPost,
  type PostView,
  type PostsPage,
} from "@/lib/api/posts";

export { flattenPosts } from "./pages";

/**
 * The Following feed and a reader's posts, paged with the server's cursor.
 * Neither is persisted (their keys aren't in the query client's persisted
 * list): a feed is fresh on every start. Must be used inside a ClerkProvider.
 */

export const feedKey = (userId: string | null | undefined) => ["feed", userId ?? "none"] as const;
export const profilePostsKey = (username: string) => ["profile-posts", username.toLowerCase()] as const;

export function useFeed() {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth();
  return useInfiniteQuery({
    queryKey: feedKey(userId),
    queryFn: ({ pageParam }) => getFeed(getToken, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last: FeedPage) => ("nextCursor" in last ? last.nextCursor : null),
    enabled: isLoaded && !!isSignedIn,
    staleTime: 30 * 1000,
  });
}

/** A reader's posts (`mine` on your own). `null` page = no such reader. */
export function useProfilePosts(username: string | null | undefined) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  return useInfiniteQuery({
    queryKey: profilePostsKey(username ?? ""),
    queryFn: ({ pageParam }) => getProfilePosts(username ?? "", isSignedIn ? getToken : undefined, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last: PostsPage | null) => last?.nextCursor ?? null,
    enabled: isLoaded && !!username,
    staleTime: 30 * 1000,
  });
}

/** Takes a post out of every loaded feed and profile list. */
function dropPost(qc: QueryClient, id: string) {
  const strip = <P extends { posts?: PostView[] } | null>(data: InfiniteData<P> | undefined) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page) =>
            page && page.posts ? { ...page, posts: page.posts.filter((p) => p.id !== id) } : page,
          ),
        }
      : data;
  qc.setQueriesData<InfiniteData<FeedPage>>({ queryKey: ["feed"] }, (d) =>
    strip(d as InfiniteData<{ posts?: PostView[] }> | undefined) as InfiniteData<FeedPage> | undefined,
  );
  qc.setQueriesData<InfiniteData<PostsPage | null>>({ queryKey: ["profile-posts"] }, (d) => strip(d));
}

/** Posting: the new post goes first in your own posts (your feed never shows your own). */
export function useCreatePost(myUsername: string | null | undefined) {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (post: NewPost) => createPost(getToken, post),
    onSuccess: (post) => {
      if (!myUsername) return;
      qc.setQueryData<InfiniteData<PostsPage | null>>(profilePostsKey(myUsername), (d) =>
        d && d.pages.length > 0
          ? {
              ...d,
              pages: [
                { posts: [post, ...(d.pages[0]?.posts ?? [])], nextCursor: d.pages[0]?.nextCursor ?? null },
                ...d.pages.slice(1),
              ],
            }
          : d,
      );
      void qc.invalidateQueries({ queryKey: profilePostsKey(myUsername) });
    },
  });
}

export function useDeletePost() {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deletePost(getToken, id),
    onSuccess: (_d, id) => dropPost(qc, id),
  });
}
