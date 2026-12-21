import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAuth } from "@clerk/expo";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { isClerkConfigured } from "@/constants/config";
import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing } from "@/theme/tokens";
import { BackBar } from "@/components/recordings/BackBar";
import { RecordingPlayer } from "@/components/recordings/RecordingPlayer";
import { ConfirmSheet, type ConfirmRequest } from "@/components/ConfirmSheet";
import { EmptyState } from "@/components/EmptyState";
import { ErrorMessage } from "@/components/ErrorMessage";
import { ErrorState } from "@/components/ErrorState";
import { useToast } from "@/components/Toast";
import { SaveToPhone } from "@/components/recordings/SaveToPhone";
import type { MyRecordingDetail, RecordingAction } from "@/lib/api/readerProfile";
import type { SavedRecording } from "@/features/recordings/savedIndex";
import type { NowPlayingItem } from "@/features/recordings/nowPlaying";
import {
  removeSavedRecording,
  savedFileUri,
  useClaimSavedAsHost,
  useSavedRecording,
} from "@/features/recordings/savedRecordings";
import {
  useDeleteRecording,
  useMyRecording,
  useRecordingVisibility,
} from "@/features/recordings/useRecordings";
import {
  audienceLabel,
  deletedLabel,
  expiresSoon,
  expiryLabel,
  isSaving,
  lengthLabel,
  recordedOn,
  recordingTitle,
} from "@/features/recordings/format";

/**
 * One recording, for its host: play it, share a link, publish it to
 * followers, or delete it. Opened from Your recordings, and from the expiry
 * push at `/recordings/<id>` (resolved in src/utils/deepLinks.ts).
 *
 * A copy saved on the phone plays from the phone, offline too, and outlives
 * the 10-day expiry; Delete removes it with the server's (the user,
 * 2026-12-21; `docs/contracts/recordings.md`).
 */
export default function RecordingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { palette } = useTheme();
  return (
    <View style={[styles.screen, { backgroundColor: palette.paper }]}>
      <BackBar label="Recordings" fallback="/recordings" />
      {isClerkConfigured ? (
        <RecordingBody id={String(id ?? "")} />
      ) : (
        <EmptyState kicker="Chautari" title="Sign in to hear it" description="Recordings are kept in their host's account." />
      )}
    </View>
  );
}

function RecordingBody({ id }: { id: string }) {
  const router = useRouter();
  const { palette } = useTheme();
  const { isLoaded, isSignedIn } = useAuth();
  const { data: rec, isPending, isError, refetch } = useMyRecording(id);
  const { hydrated, saved } = useSavedRecording(id);

  if (!hydrated) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={palette.quiet} />
      </View>
    );
  }
  // The phone's copy, when the server can't say anything about it: offline,
  // or no longer in the account (deleted rows are kept 30 days, then 404).
  if (saved && rec === undefined && isError) {
    return <SavedCopyOnly entry={saved} note="You're offline. This is the copy saved on your phone." />;
  }
  if (saved && rec === null) {
    return <SavedCopyOnly entry={saved} note="It's no longer in your account. This copy is only on this phone." last />;
  }

  if (!isLoaded || (isSignedIn && isPending)) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={palette.quiet} />
      </View>
    );
  }
  if (!isSignedIn) {
    return (
      <EmptyState
        kicker="Chautari"
        title="Sign in to hear it"
        description="Recordings are kept in their host's account."
        actionLabel="Sign in"
        onAction={() => router.push("/sign-in")}
      />
    );
  }
  if (isError && rec === undefined) {
    return (
      <ErrorState
        title="Connection issue"
        message="This recording couldn't be loaded. Check your connection and try again."
        onRetry={() => void refetch()}
      />
    );
  }
  if (!rec) {
    return (
      <EmptyState
        kicker="Chautari"
        title="Recording not found"
        description="It may have been deleted, or it belongs to another account."
        actionLabel="Your recordings"
        onAction={() => router.replace("/recordings")}
      />
    );
  }
  return <RecordingDetail rec={rec} />;
}

function RecordingDetail({ rec }: { rec: MyRecordingDetail }) {
  const router = useRouter();
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const visibility = useRecordingVisibility();
  const remove = useDeleteRecording();
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<RecordingAction | null>(null);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const { saved } = useSavedRecording(rec.id);
  useClaimSavedAsHost(rec.id, true, saved?.kind === "shared");
  const fileUri = saved ? savedFileUri(saved) : null;

  const title = recordingTitle(rec);
  /** On the server and ready: sharing, publishing and saving are offered. */
  const live = rec.status === "complete" && !rec.deleted;
  /** It can be heard: from the server, or from the phone's copy. */
  const playable = live || (rec.status === "complete" && !!fileUri);
  const meta = [recordedOn(rec.recordedAt), lengthLabel(rec.durationMs)].filter(Boolean).join(" · ");
  const expiry = expiryLabel(rec.expiresAt, now);

  const change = async (action: RecordingAction) => {
    setError(null);
    setBusy(action);
    try {
      return await visibility.mutateAsync({ id: rec.id, action });
    } catch (e) {
      setError((e as Error).message || "Something went wrong.");
      return null;
    } finally {
      setBusy(null);
    }
  };

  const openShareSheet = async (url: string) => {
    try {
      await Share.share(
        Platform.select({
          ios: { title, url, message: `${title}: a Chautari recording` },
          default: { title, message: `${title}: a Chautari recording\n${url}` },
        }),
      );
    } catch {
      /* dismissed */
    }
  };

  const shareLink = async () => {
    if (rec.shareUrl) {
      await openShareSheet(rec.shareUrl);
      return;
    }
    const updated = await change("share");
    if (updated?.shareUrl) {
      toast.show({ icon: "check", message: "Link made. Anyone with it can listen." });
      await openShareSheet(updated.shareUrl);
    }
  };

  const stopSharing = () =>
    setConfirm({
      title: "Stop sharing this link?",
      message:
        "The link stops working for everyone who has it. If you share again, you get a new link.",
      confirmLabel: "Stop sharing",
      cancelLabel: "Keep sharing",
      onConfirm: async () => {
        const updated = await change("unshare");
        if (updated) toast.show({ icon: "check", message: "The link no longer works." });
      },
    });

  const togglePublish = async () => {
    const publishing = !rec.publishedAt;
    const updated = await change(publishing ? "publish" : "unpublish");
    if (updated) {
      toast.show({
        icon: "check",
        message: publishing ? "Published to your followers." : "Taken off your followers' feed.",
      });
    }
  };

  const askDelete = () =>
    setConfirm({
      title: "Delete this recording?",
      message: [
        rec.shareUrl
          ? "The audio is deleted for good, and the shared link stops working."
          : "The audio is deleted for good.",
        saved ? "The copy saved on this phone goes too." : null,
      ]
        .filter(Boolean)
        .join(" "),
      confirmLabel: "Delete",
      cancelLabel: "Keep it",
      destructive: true,
      onConfirm: async () => {
        setError(null);
        try {
          await remove.mutateAsync(rec.id);
          await removeSavedRecording(rec.id);
          toast.show({ icon: "check", message: "Recording deleted." });
          if (router.canGoBack()) router.back();
          else router.replace("/recordings");
        } catch (e) {
          setError((e as Error).message || "Something went wrong.");
        }
      },
    });

  return (
    <>
      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: Math.max(40, insets.bottom + 24) }]}
      >
        <Text style={[styles.kicker, { color: palette.red }]}>Chautari recording</Text>
        <Text style={[styles.title, { color: palette.ink }]}>{title}</Text>
        {meta ? <Text style={[styles.meta, { color: palette.quiet }]}>{meta}</Text> : null}

        {rec.deleted ? (
          <Text style={[styles.notice, { color: palette.quiet }]}>
            {deletedLabel(rec.deletedReason)}.
            {fileUri ? " Your copy on this phone still plays." : ""}
          </Text>
        ) : isSaving(rec) ? (
          <View style={styles.savingRow}>
            <ActivityIndicator size="small" color={palette.quiet} />
            <Text style={[styles.notice, styles.flush, { color: palette.quiet }]}>
              {rec.status === "active"
                ? "The room is still being recorded."
                : "Saving. It will be ready in a moment."}
            </Text>
          </View>
        ) : rec.status === "failed" ? (
          <Text style={[styles.notice, { color: palette.red }]}>This recording couldn&apos;t be saved.</Text>
        ) : null}

        {playable ? <RecordingPlayer item={ownItem(rec, fileUri ?? rec.audioUrl)} durationMs={rec.durationMs} /> : null}

        {live ? (
          <View style={[styles.audience, { borderTopColor: palette.rule }]}>
            <Text style={[styles.label, { color: palette.quiet }]}>Who can hear it</Text>
            <Text style={[styles.audienceText, { color: palette.ink }]}>{audienceLabel(rec)}</Text>
            {expiry ? (
              <Text
                style={[
                  styles.expiry,
                  { color: expiresSoon(rec.expiresAt, now) ? palette.red : palette.quiet },
                ]}
              >
                Deleted {expiry} unless you share or publish it.
              </Text>
            ) : null}
          </View>
        ) : null}

        {error ? (
          <ErrorMessage message={error} onDismiss={() => setError(null)} style={styles.error} />
        ) : null}

        {live ? (
          <View style={styles.actions}>
            <ActionRow
              title={rec.shareUrl ? "Share the link" : "Share a link"}
              detail="Anyone with the link can listen, without an account."
              busy={busy === "share"}
              onPress={() => void shareLink()}
            />
            {rec.shareUrl ? (
              <ActionRow
                title="Stop sharing"
                detail="The link stops working."
                busy={busy === "unshare"}
                onPress={stopSharing}
              />
            ) : null}
            <ActionRow
              title={rec.publishedAt ? "Unpublish" : "Publish to your followers"}
              detail={
                rec.publishedAt
                  ? "It's in your followers' Following feed."
                  : "It goes into your followers' Following feed."
              }
              busy={busy === "publish" || busy === "unpublish"}
              onPress={() => void togglePublish()}
            />
            <SaveToPhone
              meta={ownMeta(rec)}
              audioUrl={rec.audioUrl}
              sizeHint={rec.sizeBytes}
              canFetchAgain
            />
          </View>
        ) : playable ? (
          <View style={styles.actions}>
            <SaveToPhone meta={ownMeta(rec)} audioUrl={null} canFetchAgain={false} />
          </View>
        ) : null}

        {!rec.deleted && !isSaving(rec) ? (
          <ActionRow title="Delete recording" danger onPress={askDelete} />
        ) : null}
      </ScrollView>
      <ConfirmSheet request={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}

type OwnFields = Pick<MyRecordingDetail, "id" | "title" | "recordedAt" | "durationMs"> & {
  bannerUrl?: string | null;
};

/** What the phone keeps about the host's own recording. */
function ownMeta(rec: OwnFields) {
  return {
    id: rec.id,
    kind: "host" as const,
    token: null,
    title: rec.title,
    recordedAt: rec.recordedAt,
    durationMs: rec.durationMs,
    host: null,
    bannerUrl: rec.bannerUrl ?? null,
  };
}

/** The host's own recording, for the app's player; null with nothing to play from. */
function ownItem(rec: OwnFields, url: string | null): NowPlayingItem | null {
  if (!url) return null;
  return {
    id: rec.id,
    title: recordingTitle(rec),
    subtitle: "Your recording",
    url,
    durationMs: rec.durationMs,
    route: `/recordings/${rec.id}`,
    bannerUrl: rec.bannerUrl ?? null,
  };
}

/**
 * The host's recording when only the phone's copy is there to show: offline,
 * or gone from the account. `last` = the server has no copy any more.
 */
function SavedCopyOnly({ entry, note, last }: { entry: SavedRecording; note: string; last?: boolean }) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const meta = [recordedOn(entry.recordedAt), lengthLabel(entry.durationMs)].filter(Boolean).join(" · ");
  return (
    <ScrollView
      contentContainerStyle={[styles.body, { paddingBottom: Math.max(40, insets.bottom + 24) }]}
    >
      <Text style={[styles.kicker, { color: palette.red }]}>Chautari recording</Text>
      <Text style={[styles.title, { color: palette.ink }]}>{recordingTitle(entry)}</Text>
      {meta ? <Text style={[styles.meta, { color: palette.quiet }]}>{meta}</Text> : null}
      <Text style={[styles.notice, { color: palette.quiet }]}>{note}</Text>
      <RecordingPlayer item={ownItem(entry, savedFileUri(entry))} durationMs={entry.durationMs} />
      <View style={styles.actions}>
        <SaveToPhone meta={ownMeta(entry)} audioUrl={null} canFetchAgain={!last} />
      </View>
    </ScrollView>
  );
}

function ActionRow({
  title,
  detail,
  busy,
  danger,
  onPress,
}: {
  title: string;
  detail?: string;
  busy?: boolean;
  danger?: boolean;
  onPress: () => void;
}) {
  const { palette } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityState={{ busy: !!busy }}
      style={({ pressed }) => [
        styles.action,
        { borderBottomColor: palette.rule },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.actionText}>
        <Text style={[styles.actionTitle, { color: danger ? palette.red : palette.ink }]}>{title}</Text>
        {detail ? <Text style={[styles.actionDetail, { color: palette.quiet }]}>{detail}</Text> : null}
      </View>
      {busy ? <ActivityIndicator size="small" color={palette.quiet} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 48 },
  body: { paddingHorizontal: spacing.gutter, paddingTop: 20 },
  kicker: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 11,
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  title: { fontFamily: fontFamilies.serifMedium, fontSize: 26, lineHeight: 32, marginTop: 6 },
  meta: { fontFamily: fontFamilies.sansRegular, fontSize: 13, marginTop: 6 },
  notice: { fontFamily: fontFamilies.sansMedium, fontSize: 13, marginTop: 16 },
  savingRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 16 },
  flush: { marginTop: 0 },
  audience: { marginTop: 28, paddingTop: 16, borderTopWidth: 1 },
  label: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 11,
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  audienceText: { fontFamily: fontFamilies.serifMedium, fontSize: 18, marginTop: 4 },
  expiry: { fontFamily: fontFamilies.sansRegular, fontSize: 13, lineHeight: 19, marginTop: 4 },
  error: { marginTop: 16 },
  actions: { marginTop: 20 },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  actionText: { flex: 1, minWidth: 0 },
  actionTitle: { fontFamily: fontFamilies.sansMedium, fontSize: 15 },
  actionDetail: { fontFamily: fontFamilies.sansRegular, fontSize: 12, lineHeight: 17, marginTop: 2 },
  pressed: { opacity: 0.7 },
});
