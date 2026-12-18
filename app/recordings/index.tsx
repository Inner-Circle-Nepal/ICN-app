import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@clerk/expo";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { isClerkConfigured } from "@/constants/config";
import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing } from "@/theme/tokens";
import { BackBar } from "@/components/recordings/BackBar";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import type { MyRecording } from "@/lib/api/readerProfile";
import { useMyRecordings } from "@/features/recordings/useRecordings";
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
 * Your recordings (You → Your recordings): the rooms this reader hosted that
 * were recorded, newest first. A recording that nobody else can hear is
 * deleted 10 days after it ends, so each private one says when. Deleted ones
 * stay listed, greyed, for 30 days so the host can see what became of them.
 */
export default function RecordingsScreen() {
  const { palette } = useTheme();
  return (
    <View style={[styles.screen, { backgroundColor: palette.paper }]}>
      <BackBar label="You" fallback="/you" />
      {isClerkConfigured ? <RecordingsList /> : <SignedOut />}
    </View>
  );
}

function RecordingsList() {
  const router = useRouter();
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const { isLoaded, isSignedIn } = useAuth();
  const { data, isPending, isError, refetch, isRefetching } = useMyRecordings();

  // For "deleted in 3 days"; a minute is fine enough.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  if (!isLoaded) return <Loading />;
  if (!isSignedIn) return <SignedOut />;
  if (isPending) return <Loading />;
  if (isError && !data) {
    return (
      <ErrorState
        title="Connection issue"
        message="Your recordings couldn't be loaded. Check your connection and try again."
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <FlatList
      data={data}
      keyExtractor={(r) => r.id}
      contentContainerStyle={[styles.body, { paddingBottom: Math.max(40, insets.bottom + 24) }]}
      refreshControl={
        <RefreshControl
          refreshing={isRefetching}
          onRefresh={() => void refetch()}
          tintColor={palette.quiet}
          colors={[palette.red]}
        />
      }
      ListHeaderComponent={
        <View style={styles.header}>
          <Text style={[styles.title, { color: palette.ink }]}>Your recordings</Text>
          <Text style={[styles.intro, { color: palette.quiet }]}>
            Rooms you hosted that were recorded. Only you can hear a recording until you
            share or publish it, and one nobody else can hear is deleted 10 days after
            the room.
          </Text>
        </View>
      }
      ListEmptyComponent={
        <EmptyState
          kicker="Chautari"
          title="No recordings yet"
          description="When you host a room, press the cassette in its top bar to record it. The recording is saved here."
        />
      }
      renderItem={({ item }) => (
        <RecordingRow
          rec={item}
          now={now}
          onOpen={() => router.push(`/recordings/${item.id}`)}
        />
      )}
    />
  );
}

function RecordingRow({ rec, now, onOpen }: { rec: MyRecording; now: number; onOpen: () => void }) {
  const { palette } = useTheme();
  const saving = isSaving(rec);
  const meta = [recordedOn(rec.recordedAt), lengthLabel(rec.durationMs)].filter(Boolean).join(" · ");
  const expiry = expiryLabel(rec.expiresAt, now);
  const soon = expiresSoon(rec.expiresAt, now);

  let state: React.ReactNode;
  if (rec.deleted) {
    state = <Text style={[styles.state, { color: palette.quiet }]}>{deletedLabel(rec.deletedReason)}</Text>;
  } else if (rec.status === "failed") {
    state = (
      <Text style={[styles.state, { color: palette.red }]}>The recording couldn&apos;t be saved</Text>
    );
  } else if (saving) {
    state = (
      <View style={styles.savingRow}>
        <ActivityIndicator size="small" color={palette.quiet} />
        <Text style={[styles.state, styles.flush, { color: palette.quiet }]}>
          {rec.status === "active" ? "Recording now" : "Saving…"}
        </Text>
      </View>
    );
  } else {
    state = (
      <Text style={[styles.state, { color: palette.ink2 }]}>
        {audienceLabel(rec)}
        {expiry ? (
          <Text style={{ color: soon ? palette.red : palette.quiet }}>
            {` · deleted ${expiry}`}
          </Text>
        ) : null}
      </Text>
    );
  }

  const title = recordingTitle(rec);
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${meta}`}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: palette.rule },
        rec.deleted && styles.gone,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.text}>
        <Text style={[styles.name, { color: palette.ink }]} numberOfLines={2}>
          {title}
        </Text>
        {meta ? <Text style={[styles.meta, { color: palette.quiet }]}>{meta}</Text> : null}
        {state}
      </View>
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
        <Path
          d="M9 6l6 6-6 6"
          stroke={palette.quiet}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

function Loading() {
  const { palette } = useTheme();
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={palette.quiet} />
    </View>
  );
}

function SignedOut() {
  return (
    <EmptyState
      kicker="Chautari"
      title="Sign in to see your recordings"
      description="Recordings of rooms you host are kept in your account."
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 48 },
  body: { paddingHorizontal: spacing.gutter },
  header: { paddingTop: 20, paddingBottom: 8 },
  title: { fontFamily: fontFamilies.serifMedium, fontSize: 26 },
  intro: { fontFamily: fontFamilies.sansRegular, fontSize: 13, lineHeight: 19, marginTop: 6 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  text: { flex: 1, minWidth: 0 },
  name: { fontFamily: fontFamilies.serifMedium, fontSize: 17, lineHeight: 22 },
  meta: { fontFamily: fontFamilies.sansRegular, fontSize: 12, marginTop: 3 },
  state: { fontFamily: fontFamilies.sansMedium, fontSize: 12, marginTop: 4 },
  savingRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  flush: { marginTop: 0 },
  gone: { opacity: 0.55 },
  pressed: { opacity: 0.7 },
});
