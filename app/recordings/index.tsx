import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@clerk/expo";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { isClerkConfigured } from "@/constants/config";
import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing } from "@/theme/tokens";
import { BackBar } from "@/components/recordings/BackBar";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { RecordingRow } from "@/components/recordings/RecordingRow";
import { useMyRecordings } from "@/features/recordings/useRecordings";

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
});
