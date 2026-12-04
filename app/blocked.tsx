import React, { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import Svg, { Path } from "react-native-svg";

import {
  getBlockedPeople,
  onBlockedPeopleChange,
  unblockPerson,
  type BlockedPerson,
} from "@/lib/storage/chautariBlocks";
import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing } from "@/theme/tokens";
import { Avatar } from "@/components/chautari/Avatar";
import { EmptyState } from "@/components/EmptyState";
import { useToast } from "@/components/Toast";

/**
 * Blocked people (Settings → Blocked people).
 *
 * Everyone this reader has blocked in Chautari, with Unblock. Blocks live on
 * this phone only (`src/lib/storage/chautariBlocks.ts`), so this works
 * signed out and offline, and nobody is told either way. Unblocking takes
 * effect at once, including in a room that is already open.
 */
export default function BlockedPeopleScreen() {
  const router = useRouter();
  const { palette } = useTheme();
  const toast = useToast();
  const [people, setPeople] = useState<BlockedPerson[] | null>(null);

  useEffect(() => {
    let alive = true;
    void getBlockedPeople().then((list) => {
      if (alive) setPeople(list);
    });
    const off = onBlockedPeopleChange((list) => setPeople(list));
    return () => {
      alive = false;
      off();
    };
  }, []);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/settings"));

  const unblock = (person: BlockedPerson) => {
    // Off the list at once; storage then confirms through the listener.
    setPeople((list) => list?.filter((p) => p.identity !== person.identity) ?? list);
    void unblockPerson(person.identity);
    toast.show({ icon: "check", message: `Unblocked ${displayName(person)}.` });
  };

  return (
    <View style={[styles.screen, { backgroundColor: palette.paper }]}>
      <View style={[styles.topBar, { borderBottomColor: palette.rule }]}>
        <Pressable
          onPress={back}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={styles.backBtn}
        >
          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
            <Path
              d="M19 12H5M11 6l-6 6 6 6"
              stroke={palette.ink}
              strokeWidth={1.6}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
          <Text style={[styles.backLabel, { color: palette.ink }]}>Settings</Text>
        </Pressable>
      </View>

      {people === null ? (
        <View style={styles.loading}>
          <ActivityIndicator color={palette.quiet} />
        </View>
      ) : (
        <FlatList
          data={people}
          keyExtractor={(p) => p.identity}
          contentContainerStyle={styles.body}
          ListHeaderComponent={
            <View style={styles.header}>
              <Text style={[styles.title, { color: palette.ink }]}>Blocked people</Text>
              <Text style={[styles.intro, { color: palette.quiet }]}>
                In Chautari rooms you don&apos;t hear them or see their chat. Blocking is
                kept on this phone, and they aren&apos;t told.
              </Text>
            </View>
          }
          ListEmptyComponent={
            <EmptyState
              kicker="Chautari"
              title="No one blocked"
              description="To block someone, tap them in a room, or press and hold one of their chat messages."
            />
          }
          renderItem={({ item }) => (
            <BlockedRow
              person={item}
              onOpen={
                item.username ? () => router.push(`/user/${item.username}`) : undefined
              }
              onUnblock={() => unblock(item)}
            />
          )}
        />
      )}
    </View>
  );
}

function displayName(person: BlockedPerson): string {
  return person.name ?? (person.username ? `@${person.username}` : "this person");
}

function BlockedRow({
  person,
  onOpen,
  onUnblock,
}: {
  person: BlockedPerson;
  onOpen?: () => void;
  onUnblock: () => void;
}) {
  const { palette } = useTheme();
  const name = person.name ?? (person.username ? `@${person.username}` : "Someone you blocked");
  const meta = [
    person.name && person.username ? `@${person.username}` : null,
    person.blockedAt ? `Blocked ${blockedOn(person.blockedAt)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <View style={[styles.row, { borderBottomColor: palette.rule }]}>
      <Pressable
        onPress={onOpen}
        disabled={!onOpen}
        accessibilityRole={onOpen ? "button" : undefined}
        accessibilityLabel={onOpen ? `Open ${name}'s profile` : name}
        style={({ pressed }) => [styles.who, pressed && onOpen ? styles.pressed : null]}
      >
        <Avatar name={person.name ?? person.username ?? "?"} size="md" imageUrl={person.avatarUrl} />
        <View style={styles.text}>
          <Text style={[styles.name, { color: palette.ink }]} numberOfLines={1}>
            {name}
          </Text>
          {meta ? (
            <Text style={[styles.meta, { color: palette.quiet }]} numberOfLines={1}>
              {meta}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        onPress={onUnblock}
        accessibilityRole="button"
        accessibilityLabel={`Unblock ${name}`}
        hitSlop={8}
        style={({ pressed }) => [
          styles.unblock,
          { borderColor: palette.ink },
          pressed && styles.pressed,
        ]}
      >
        <Text style={[styles.unblockText, { color: palette.ink }]}>Unblock</Text>
      </Pressable>
    </View>
  );
}

/** "3 Dec 2026", in the phone's time zone. */
function blockedOn(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: {
    height: 48,
    paddingHorizontal: spacing.gutter,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
  },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36 },
  backLabel: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 48 },
  body: { paddingHorizontal: spacing.gutter, paddingBottom: 40 },
  header: { paddingTop: 20, paddingBottom: 8 },
  title: { fontFamily: fontFamilies.serifMedium, fontSize: 26 },
  intro: { fontFamily: fontFamilies.sansRegular, fontSize: 13, lineHeight: 19, marginTop: 6 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  who: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  text: { flex: 1, minWidth: 0 },
  name: { fontFamily: fontFamilies.serifMedium, fontSize: 17 },
  meta: { fontFamily: fontFamilies.sansRegular, fontSize: 12, marginTop: 2 },
  unblock: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 7 },
  unblockText: { fontFamily: fontFamilies.sansMedium, fontSize: 13 },
  pressed: { opacity: 0.7 },
});
