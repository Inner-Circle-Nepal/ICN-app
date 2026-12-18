import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing } from "@/theme/tokens";
import { HandButton } from "./HandButton";
import type { HelpTargets } from "./RoomHelp";
import { REACTIONS, type ReactionId } from "@/features/chautari/reactions";
import { HandIcon, HangUpIcon, LeaveIcon, MicIcon, ReactIcon } from "./RoomIcons";

/**
 * The bar under a Chautari room. On the left, the host's red hang-up button
 * or everyone else's door (the host and moderators then choose: leave quietly
 * or end the room for everyone); on the right,
 * the reader's own voice. Speakers get the microphone, listeners get the hand; which one
 * appears is decided by the server's grant, never by the button. The host and
 * moderators also get applause (a clap sound everyone hears). Everyone in the
 * room gets the reaction button, which opens a row of emoji above the bar.
 */

/** The emoji row closes itself after this long without a tap. */
const TRAY_IDLE_MS = 4000;

function tick() {
  void Haptics.selectionAsync().catch(() => {});
}

export function RoomControls({
  isHost,
  canModerate,
  handsCount,
  onOpenHands,
  canPublish,
  micEnabled,
  onToggleMic,
  onLeave,
  handRaised,
  onToggleHand,
  onClap,
  onReact,
  onGift,
  connected,
  insetsBottom,
  helpRef,
}: {
  isHost: boolean;
  /** Host or moderator: shows the raised-hands queue. */
  canModerate: boolean;
  handsCount: number;
  onOpenHands: () => void;
  canPublish: boolean;
  micEnabled: boolean;
  onToggleMic: () => void;
  /** The host and moderators get a choice: leave quietly or end the room. */
  onLeave: () => void;
  handRaised: boolean;
  onToggleHand: () => void;
  /** Host or moderator: applause everyone in the room hears. */
  onClap?: () => void;
  /** React with an emoji (everyone in the room). */
  onReact?: (reaction: ReactionId) => void;
  /** Anyone but the host, when gifts are on: opens the gift sheet. */
  onGift?: () => void;
  connected: boolean;
  insetsBottom: number;
  /** Lets the room's help overlay find each control. */
  helpRef?: HelpTargets["ref"];
}) {
  const { palette } = useTheme();
  const [trayOpen, setTrayOpen] = useState(false);
  // Each tap restarts the countdown; leaving the room closes it.
  const [lastTap, setLastTap] = useState(0);
  useEffect(() => {
    if (!trayOpen) return undefined;
    const t = setTimeout(() => setTrayOpen(false), TRAY_IDLE_MS);
    return () => clearTimeout(t);
  }, [trayOpen, lastTap]);
  const showTray = trayOpen && connected && Boolean(onReact);

  return (
    <View>
      {showTray ? (
        <View
          style={[
            styles.tray,
            { backgroundColor: palette.paper, borderColor: palette.rule2 },
          ]}
          accessibilityRole="toolbar"
          accessibilityLabel="Reactions"
        >
          {REACTIONS.map((r) => (
            <Pressable
              key={r.id}
              onPress={() => {
                setLastTap(Date.now());
                onReact?.(r.id);
              }}
              accessibilityRole="button"
              accessibilityLabel={`React: ${r.label}`}
              hitSlop={4}
              style={({ pressed }) => [
                styles.trayItem,
                pressed && styles.trayPressed,
              ]}
            >
              <Text style={styles.trayEmoji}>{r.emoji}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View
        style={[
          styles.bar,
          {
            backgroundColor: palette.paper,
            borderTopColor: palette.rule,
            paddingBottom: Math.max(12, insetsBottom),
          },
        ]}
      >
        <Pressable
          ref={helpRef?.("leave")}
          onPress={onLeave}
          accessibilityRole="button"
          accessibilityLabel={
            isHost ? "Leave or end this room" : "Leave this room"
          }
          style={({ pressed }) => [
            styles.round,
            isHost
              ? { borderColor: palette.red, backgroundColor: palette.red }
              : { borderColor: palette.rule2 },
            pressed && styles.pressed,
          ]}
        >
          {isHost ? (
            <HangUpIcon size={24} color="#ffffff" />
          ) : (
            <LeaveIcon size={22} color={palette.ink} />
          )}
        </Pressable>

        <View style={styles.spacer} />

        {/*
         * Applause first, apart from the reactions: it plays a sound for
         * everyone, and next to 😊 it was pressed by mistake.
         */}
        {canModerate && onClap ? (
          <Pressable
            ref={helpRef?.("clap")}
            onPress={() => {
              tick();
              onClap();
            }}
            disabled={!connected}
            accessibilityRole="button"
            accessibilityLabel="Applause: play a clapping sound for everyone in the room"
            accessibilityState={{ disabled: !connected }}
            style={({ pressed }) => [
              styles.round,
              // A stronger ring than the reactions': this one is heard by everyone.
              { borderColor: palette.ink, borderWidth: 2, opacity: connected ? 1 : 0.4 },
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.clap} accessible={false}>
              👏
            </Text>
          </Pressable>
        ) : null}
        {canModerate ? (
          <Pressable
            ref={helpRef?.("hands")}
            onPress={() => {
              tick();
              onOpenHands();
            }}
            accessibilityRole="button"
            accessibilityLabel={
              handsCount === 0
                ? "Raised hands, none waiting"
                : `Raised hands, ${handsCount} waiting`
            }
            style={({ pressed }) => [
              styles.round,
              { borderColor: palette.rule2 },
              pressed && styles.pressed,
            ]}
          >
            <HandIcon size={24} color={palette.ink} />
            {handsCount > 0 ? (
              <View style={[styles.count, { backgroundColor: palette.red }]}>
                <Text style={styles.countText}>
                  {handsCount > 99 ? "99+" : handsCount}
                </Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}


        {onReact ? (
          <Pressable
            ref={helpRef?.("react")}
            onPress={() => {
              tick();
              setTrayOpen((open) => !open);
            }}
            disabled={!connected}
            accessibilityRole="button"
            accessibilityLabel={
              showTray ? "Close reactions" : "React with an emoji"
            }
            accessibilityState={{ disabled: !connected, expanded: showTray }}
            style={({ pressed }) => [
              styles.round,
              {
                borderColor: showTray ? palette.ink : palette.rule2,
                opacity: connected ? 1 : 0.4,
              },
              pressed && styles.pressed,
            ]}
          >
            <ReactIcon size={24} color={palette.ink} />
          </Pressable>
        ) : null}

        {onGift ? (
          <Pressable
            ref={helpRef?.("gift")}
            onPress={() => {
              tick();
              onGift();
            }}
            disabled={!connected}
            accessibilityRole="button"
            accessibilityLabel="Send the host a gift"
            accessibilityState={{ disabled: !connected }}
            style={({ pressed }) => [
              styles.round,
              { borderColor: palette.rule2, opacity: connected ? 1 : 0.4 },
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.giftEmoji} accessible={false}>
              🎁
            </Text>
          </Pressable>
        ) : null}

        {canPublish ? (
          <Pressable
            ref={helpRef?.("mic")}
            onPress={() => {
              tick();
              onToggleMic();
            }}
            accessibilityRole="button"
            accessibilityLabel={
              micEnabled
                ? connected
                  ? "Mute your microphone"
                  : "Mute your microphone. Reconnecting: your voice isn't reaching the room"
                : "Unmute your microphone"
            }
            accessibilityState={{ selected: micEnabled }}
            style={({ pressed }) => [
              styles.round,
              /*
               * A live mic while reconnecting is amber: the speaker may keep
               * talking, but nobody hears them until the room is back.
               */
              micEnabled && !connected
                ? { borderColor: palette.caution, backgroundColor: palette.caution }
                : {
                    borderColor: palette.ink,
                    backgroundColor: micEnabled ? palette.ink : "transparent",
                  },
              pressed && styles.pressed,
            ]}
          >
            <MicIcon
              size={24}
              color={
                micEnabled ? (connected ? palette.paper : palette.onCaution) : palette.ink
              }
              off={!micEnabled}
            />
          </Pressable>
        ) : (
          <View ref={helpRef?.("hand")} collapsable={false}>
            <HandButton
              raised={handRaised}
              busy={false}
              disabled={!connected}
              onPress={() => {
                tick();
                onToggleHand();
              }}
            />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Floats over the room rather than pushing it up.
  tray: {
    position: "absolute",
    bottom: "100%",
    right: spacing.gutter,
    zIndex: 10,
    flexDirection: "row",
    marginBottom: 8,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 28,
    borderWidth: 1,
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  trayItem: {
    width: 46,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
  },
  trayPressed: { transform: [{ scale: 1.25 }] },
  trayEmoji: { fontSize: 28, lineHeight: 34 },
  giftEmoji: { fontSize: 22, lineHeight: 28 },
  clap: { fontSize: 22, lineHeight: 28 },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    gap: 8,
  },
  spacer: { flex: 1 },
  round: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  count: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  countText: {
    color: "#ffffff",
    fontFamily: fontFamilies.sansMedium,
    fontSize: 10.5,
  },
  pressed: { opacity: 0.7 },
});
