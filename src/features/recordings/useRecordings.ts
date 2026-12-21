import { useAuth } from "@clerk/expo";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import {
  deleteMyRecording,
  getMyRecording,
  getMyRecordings,
  getSharedRecording,
  setRecordingVisibility,
  type MyRecording,
  type MyRecordingDetail,
  type RecordingAction,
} from "@/lib/api/readerProfile";

import { isSaving } from "./format";

/**
 * "Your recordings": the rooms this reader hosted that were recorded.
 *
 * Everything comes from the server (`/api/reader/recordings`); a change
 * (share, publish, delete) puts the recording the server returns into both
 * the list and the single-recording cache, so every screen agrees at once.
 * Must be used inside a ClerkProvider.
 */

export const recordingsKey = (userId: string | null | undefined) =>
  ["recordings", userId ?? "none"] as const;
export const recordingKey = (userId: string | null | undefined, id: string) =>
  ["recordings", userId ?? "none", id] as const;

/** While one is still being saved, look again every 10 s until it's ready. */
const SAVING_POLL_MS = 10_000;

export function useMyRecordings() {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth();
  return useQuery({
    queryKey: recordingsKey(userId),
    queryFn: () => getMyRecordings(getToken),
    enabled: isLoaded && !!isSignedIn,
    staleTime: 30 * 1000,
    refetchInterval: (q) => (q.state.data?.some(isSaving) ? SAVING_POLL_MS : false),
  });
}

/**
 * One recording with its playback link. `null` data = not found (not theirs,
 * or gone). The link is signed for 6 hours, so it is kept for an hour before
 * being asked for again.
 */
export function useMyRecording(id: string) {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth();
  const qc = useQueryClient();
  return useQuery({
    queryKey: recordingKey(userId, id),
    queryFn: () => getMyRecording(getToken, id),
    enabled: isLoaded && !!isSignedIn && !!id,
    staleTime: 60 * 60 * 1000,
    // Show what the list already knows while the link loads.
    placeholderData: () => {
      const row = qc.getQueryData<MyRecording[]>(recordingsKey(userId))?.find((r) => r.id === id);
      return row ? { ...row, audioUrl: null } : undefined;
    },
    refetchInterval: (q) => (q.state.data && isSaving(q.state.data) ? SAVING_POLL_MS : false),
  });
}

/** Put the server's answer into the list and the single recording, keeping a playback link already held. */
function store(qc: QueryClient, userId: string | null | undefined, rec: MyRecording) {
  qc.setQueryData<MyRecording[]>(recordingsKey(userId), (list) =>
    list?.map((r) => (r.id === rec.id ? rec : r)),
  );
  qc.setQueryData<MyRecordingDetail | null>(recordingKey(userId, rec.id), (old) => ({
    ...rec,
    audioUrl: rec.deleted ? null : (old?.audioUrl ?? null),
  }));
}

export function useRecordingVisibility() {
  const { userId, getToken } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: RecordingAction }) =>
      setRecordingVisibility(getToken, id, action),
    onSuccess: (rec) => store(qc, userId, rec),
  });
}

export function useDeleteRecording() {
  const { userId, getToken } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteMyRecording(getToken, id),
    onSuccess: (rec) => store(qc, userId, rec),
  });
}

/**
 * A recording someone shared (`icn.news/recording/<token>`), for anyone,
 * signed in or not. `null` data = not available. Not persisted (the key is
 * not in the query client's persisted list), and the 6-hour link is kept an
 * hour, as for the host's own.
 */
export function useSharedRecording(token: string) {
  return useQuery({
    queryKey: ["shared-recording", token] as const,
    queryFn: () => getSharedRecording(token),
    enabled: !!token,
    staleTime: 60 * 60 * 1000,
  });
}
