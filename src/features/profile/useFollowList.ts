import { useAuth } from "@clerk/expo";
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";

import {
  followUser,
  getFollowList,
  unfollowUser,
  type FollowListKind,
  type FollowListPage,
} from "@/lib/api/readerProfile";

import { withFollowing } from "./followList";
import { followStatusKey } from "./useFollow";

/**
 * Your followers and the people you follow (private to you: the site refuses
 * anyone else). Paged with the server's cursor, never persisted.
 */
export const followListKey = (list: FollowListKind, username: string) =>
  ["follow-list", list, username.toLowerCase()] as const;

export function useFollowList(list: FollowListKind, username: string | null | undefined) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  return useInfiniteQuery({
    queryKey: followListKey(list, username ?? ""),
    queryFn: ({ pageParam }) => getFollowList(getToken, username ?? "", list, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last: FollowListPage) => last.nextCursor,
    enabled: isLoaded && !!isSignedIn && !!username,
    staleTime: 30 * 1000,
  });
}

/**
 * Follow back or unfollow from a list row: the row changes at once (and
 * back if the server refuses), and both your counts and theirs are asked
 * again afterwards.
 */
export function useFollowFromList(myUsername: string) {
  const { getToken } = useAuth();
  const qc = useQueryClient();

  const setEverywhere = (username: string, following: boolean) =>
    qc.setQueriesData<InfiniteData<FollowListPage>>({ queryKey: ["follow-list"] }, (d) =>
      withFollowing(d, username, following),
    );

  return useMutation({
    mutationFn: ({ username, follow }: { username: string; follow: boolean }) =>
      follow ? followUser(getToken, username) : unfollowUser(getToken, username),
    onMutate: ({ username, follow }) => setEverywhere(username, follow),
    onError: (_e, { username, follow }) => setEverywhere(username, !follow),
    onSettled: (_d, _e, { username }) => {
      void qc.invalidateQueries({ queryKey: followStatusKey(myUsername) });
      void qc.invalidateQueries({ queryKey: followStatusKey(username) });
    },
  });
}
