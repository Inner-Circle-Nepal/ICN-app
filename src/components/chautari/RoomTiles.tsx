import React, { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Reanimated, {
  cancelAnimation,
  LinearTransition,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  ZoomIn,
  ZoomOut,
} from "react-native-reanimated";

import type { RoomMember } from "@/features/chautari/useChautariRoom";
import { useTheme } from "@/hooks/useTheme";
import { fontFamilies } from "@/theme/tokens";
import { Avatar } from "./Avatar";
import { HandIcon, MicIcon } from "./RoomIcons";

/**
 * The people in a Chautari room.
 *
 * A tile shows who someone is and what state they are in, and nothing else:
 * the red ring is live speech, the badge on the avatar is a muted microphone
 * or a raised hand. Everything that can be done to a person lives behind a
 * tap, so the grid stays a grid of faces.
 */

type TileProps = {
  member: RoomMember;
  /** The reader has blocked this person and is not hearing them. */
  blocked: boolean;
  /** The reader's own picture, for their own tile before the room carries it. */
  localImageUrl: string | null;
  onPress: (member: RoomMember) => void;
};

/*
 * People arriving zoom and fade in, people leaving shrink away, and everyone
 * else slides to their new place (someone moved to the stage, someone left).
 * Native (Reanimated). Tiles already there when the room opens don't animate:
 * the room screen wraps the lists in <LayoutAnimationConfig skipEntering>.
 */
const TILE_IN = ZoomIn.duration(260);
const TILE_OUT = ZoomOut.duration(200);
const TILE_MOVE = LinearTransition.duration(260);

/**
 * A raised hand waves: a quick back-and-forth every couple of seconds, then
 * still, so a host scanning a full room spots it without the room twitching.
 * Still for readers who turned on "reduce motion". Native (Reanimated).
 */
function WavingHand({ color }: { color: string }) {
  const reduceMotion = useReducedMotion();
  const tilt = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    const swing = (deg: number) => withTiming(deg, { duration: 90 });
    tilt.set(
      withRepeat(
        withSequence(
          swing(-18),
          swing(16),
          swing(-12),
          swing(8),
          withTiming(0, { duration: 90 }),
          withDelay(1700, withTiming(0, { duration: 0 })),
        ),
        -1,
      ),
    );
    return () => cancelAnimation(tilt);
  }, [reduceMotion, tilt]);
  const wave = useAnimatedStyle(() => ({ transform: [{ rotate: `${tilt.get()}deg` }] }));
  return (
    <Reanimated.View style={wave}>
      <HandIcon size={13} color={color} />
    </Reanimated.View>
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  const { palette } = useTheme();
  return (
    <View
      style={[styles.badge, { backgroundColor: palette.paper, borderColor: palette.rule2 }]}
    >
      {children}
    </View>
  );
}

function firstName(full: string): string {
  const i = full.indexOf(" ");
  return i === -1 ? full : full.slice(0, i);
}

export const SpeakerTile = React.memo(function SpeakerTile({
  member: p,
  blocked,
  localImageUrl,
  onPress,
}: TileProps) {
  const { palette } = useTheme();
  const speaking = p.isSpeaking && !p.isMuted && !blocked;
  const state = blocked ? "Blocked" : speaking ? "Speaking" : p.isMuted ? "Muted" : "On stage";

  return (
    <Reanimated.View
      entering={TILE_IN}
      exiting={TILE_OUT}
      layout={TILE_MOVE}
      style={styles.speakerCell}
    >
    <Pressable
      onPress={() => onPress(p)}
      accessibilityRole="button"
      accessibilityLabel={`${p.name}${p.isLocal ? ", you" : ""}${p.isHost ? ", host" : p.isModerator ? ", moderator" : ""}. ${state}.`}
      style={({ pressed }) => [styles.speakerTile, pressed && styles.pressed]}
    >
      <View>
        <Avatar
          name={p.name}
          size="xl"
          speaking={speaking}
          imageUrl={p.avatarUrl ?? (p.isLocal ? localImageUrl : null)}
        />
        {p.isMuted && !blocked ? (
          <Badge>
            <MicIcon size={13} color={palette.ink2} off />
          </Badge>
        ) : null}
      </View>
      <Text style={[styles.speakerName, { color: palette.ink }]} numberOfLines={1}>
        {p.isLocal ? "You" : p.name}
      </Text>
      {p.isHost || p.isModerator || blocked ? (
        <Text
          style={[
            styles.tag,
            { color: blocked ? palette.quiet : p.isHost ? palette.red : palette.ink2 },
          ]}
          numberOfLines={1}
        >
          {blocked ? "Blocked" : p.isHost ? "Host" : "Moderator"}
        </Text>
      ) : null}
    </Pressable>
    </Reanimated.View>
  );
});

export const ListenerTile = React.memo(function ListenerTile({
  member: p,
  blocked,
  localImageUrl,
  onPress,
}: TileProps) {
  const { palette } = useTheme();

  return (
    <Reanimated.View
      entering={TILE_IN}
      exiting={TILE_OUT}
      layout={TILE_MOVE}
      style={styles.listenerCell}
    >
    <Pressable
      onPress={() => onPress(p)}
      accessibilityRole="button"
      accessibilityLabel={`${p.name}${p.isLocal ? ", you" : ""}. Listening.${p.handRaised ? " Hand raised." : ""}${blocked ? " Blocked." : ""}`}
      style={({ pressed }) => [styles.listenerTile, pressed && styles.pressed]}
    >
      <View>
        <Avatar
          name={p.name}
          size="md"
          imageUrl={p.avatarUrl ?? (p.isLocal ? localImageUrl : null)}
        />
        {p.handRaised ? (
          <Badge>
            <WavingHand color={palette.ink} />
          </Badge>
        ) : null}
      </View>
      <Text style={[styles.listenerName, { color: palette.ink2 }]} numberOfLines={1}>
        {p.isLocal ? "You" : firstName(p.name)}
      </Text>
      {blocked ? (
        <Text style={[styles.tag, { color: palette.quiet }]}>Blocked</Text>
      ) : null}
    </Pressable>
    </Reanimated.View>
  );
});

const styles = StyleSheet.create({
  speakerCell: { width: "33.33%" },
  speakerTile: { alignItems: "center", paddingVertical: 10 },
  speakerName: {
    fontFamily: fontFamilies.serifMedium,
    fontSize: 14,
    marginTop: 8,
    textAlign: "center",
    paddingHorizontal: 4,
  },
  // A fixed quarter, so a short last row stays left-aligned in the grid.
  listenerCell: { width: "25%" },
  listenerTile: { alignItems: "center", paddingVertical: 8 },
  listenerName: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 11.5,
    marginTop: 5,
    textAlign: "center",
  },
  tag: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 9.5,
    letterSpacing: 1.1,
    textTransform: "uppercase",
    marginTop: 2,
  },
  badge: {
    position: "absolute",
    right: -3,
    bottom: -3,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.7 },
});
