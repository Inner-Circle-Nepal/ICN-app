import React, { useEffect } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing } from "@/theme/tokens";
import { BackBar } from "@/components/recordings/BackBar";
import { RecordingPlayer } from "@/components/recordings/RecordingPlayer";
import { Avatar } from "@/components/chautari/Avatar";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { SaveToPhone } from "@/components/recordings/SaveToPhone";
import type { SharedRecording } from "@/lib/api/readerProfile";
import { useSharedRecording } from "@/features/recordings/useRecordings";
import {
  dropDeadLink,
  savedFileUri,
  useSavedByToken,
  useSavedRecording,
} from "@/features/recordings/savedRecordings";
import { lengthLabel, recordedOn, recordingTitle } from "@/features/recordings/format";
import type { NowPlayingItem } from "@/features/recordings/nowPlaying";

/**
 * A recording someone shared: `icn.news/recording/<token>`, opened from a
 * link (WhatsApp, a browser) through app/+native-intent.tsx. Anyone can
 * listen, signed in or not; the host manages it from Your recordings.
 *
 * Anyone can save it to the phone. Offline, a saved copy plays from the
 * phone; once the link answers 404 (turned off, deleted, host suspended),
 * the copy is removed (`docs/contracts/recordings.md`).
 */
export default function SharedRecordingScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const router = useRouter();
  const { palette } = useTheme();
  const linkToken = String(token ?? "");
  const { data: rec, isPending, isError, refetch } = useSharedRecording(linkToken);
  const { hydrated, saved } = useSavedByToken(linkToken);

  // The link is dead: a copy saved from it goes too.
  useEffect(() => {
    if (rec === null && linkToken) void dropDeadLink(linkToken);
  }, [rec, linkToken]);

  let body: React.ReactNode;
  if (rec) {
    body = <SharedDetail rec={rec} token={linkToken} />;
  } else if (saved && rec === undefined) {
    // Offline, or still asking: the copy on the phone plays meanwhile.
    body = <SharedDetail rec={{ ...saved, audioUrl: null }} token={linkToken} offline={isError} />;
  } else if (isError) {
    body = (
      <ErrorState
        title="Connection issue"
        message="This recording couldn't be loaded. Check your connection and try again."
        onRetry={() => void refetch()}
      />
    );
  } else if ((isPending || !hydrated) && token) {
    body = (
      <View style={styles.loading}>
        <ActivityIndicator color={palette.quiet} />
      </View>
    );
  } else {
    body = (
      <EmptyState
        kicker="Chautari"
        title="This recording isn't available"
        description="Its host may have turned the link off, or deleted the recording."
        actionLabel="Go to Chautari"
        onAction={() => router.replace("/chautari")}
      />
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: palette.paper }]}>
      <BackBar label="Chautari" fallback="/chautari" />
      {body}
    </View>
  );
}

type SharedView = Omit<SharedRecording, "audioUrl"> & { audioUrl: string | null };

function SharedDetail({ rec, token, offline }: { rec: SharedView; token: string; offline?: boolean }) {
  const router = useRouter();
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const { saved } = useSavedRecording(rec.id);
  const fileUri = saved ? savedFileUri(saved) : null;
  const meta = [recordedOn(rec.recordedAt), lengthLabel(rec.durationMs)].filter(Boolean).join(" · ");
  const host = rec.host;
  const hostName = host ? host.displayName?.trim() || `@${host.username}` : null;
  const url = fileUri ?? rec.audioUrl;
  const playItem: NowPlayingItem | null = url
    ? {
        id: rec.id,
        title: recordingTitle(rec),
        subtitle: hostName ? `Hosted by ${hostName}` : null,
        url,
        durationMs: rec.durationMs,
        route: `/recording/${token}`,
        bannerUrl: rec.bannerUrl ?? saved?.bannerUrl ?? null,
      }
    : null;

  return (
    <ScrollView
      contentContainerStyle={[styles.body, { paddingBottom: Math.max(40, insets.bottom + 24) }]}
    >
      <Text style={[styles.kicker, { color: palette.red }]}>Chautari recording</Text>
      <Text style={[styles.title, { color: palette.ink }]}>{recordingTitle(rec)}</Text>
      {meta ? <Text style={[styles.meta, { color: palette.quiet }]}>{meta}</Text> : null}

      {host && hostName ? (
        <Pressable
          onPress={() => router.push(`/user/${encodeURIComponent(host.username)}`)}
          accessibilityRole="button"
          accessibilityLabel={`Hosted by ${hostName}. Open profile`}
          style={({ pressed }) => [styles.host, { borderColor: palette.rule }, pressed && styles.pressed]}
        >
          <Avatar name={hostName} size="sm" imageUrl={host.avatarUrl} />
          <View style={styles.hostText}>
            <Text style={[styles.hostLabel, { color: palette.quiet }]}>Hosted by</Text>
            <Text style={[styles.hostName, { color: palette.ink }]} numberOfLines={1}>
              {hostName}
              {host.displayName?.trim() ? (
                <Text style={[styles.handle, { color: palette.quiet }]}>{`  @${host.username}`}</Text>
              ) : null}
            </Text>
          </View>
        </Pressable>
      ) : null}

      <RecordingPlayer item={playItem} durationMs={rec.durationMs} />
      {offline ? (
        <Text style={[styles.note, { color: palette.quiet }]}>
          You&apos;re offline. This is the copy saved on your phone.
        </Text>
      ) : null}

      <View style={styles.save}>
        <SaveToPhone
          meta={{
            id: rec.id,
            kind: "shared",
            token,
            title: rec.title,
            recordedAt: rec.recordedAt,
            durationMs: rec.durationMs,
            host: rec.host,
            bannerUrl: rec.bannerUrl ?? null,
          }}
          audioUrl={rec.audioUrl}
          canFetchAgain
        />
      </View>
    </ScrollView>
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
  host: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 20,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  hostText: { flex: 1, minWidth: 0 },
  hostLabel: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 11,
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  hostName: { fontFamily: fontFamilies.sansMedium, fontSize: 15, marginTop: 2 },
  handle: { fontFamily: fontFamilies.sansRegular, fontSize: 13 },
  note: { fontFamily: fontFamilies.sansRegular, fontSize: 13, lineHeight: 19, marginTop: 12 },
  save: { marginTop: 20 },
  pressed: { opacity: 0.7 },
});
