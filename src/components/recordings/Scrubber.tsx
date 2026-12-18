import { useMemo, useState } from "react";
import { PanResponder, StyleSheet, View, type LayoutChangeEvent } from "react-native";

import { useTheme } from "@/hooks/useTheme";

/**
 * A recording's position: tap or drag along it to move. While a finger is on
 * it the thumb follows the finger, and the player only seeks on release, so
 * dragging doesn't stutter the audio. Core `PanResponder`, because the app
 * has no Gesture Handler root outside sheets.
 */
export function Scrubber({
  position,
  duration,
  disabled,
  onSeek,
  onDragging,
}: {
  /** Seconds. */
  position: number;
  /** Seconds; 0 while unknown (the bar stays empty and can't be moved). */
  duration: number;
  disabled?: boolean;
  onSeek: (seconds: number) => void;
  /** The time under the finger while dragging, null when let go. */
  onDragging?: (seconds: number | null) => void;
}) {
  const { palette } = useTheme();
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const usable = !disabled && duration > 0 && width > 0;

  const responder = useMemo(() => {
    const at = (x: number) => Math.min(1, Math.max(0, x / width)) * duration;
    const move = (x: number) => {
      const s = at(x);
      setDrag(s);
      onDragging?.(s);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => usable,
      onMoveShouldSetPanResponder: () => usable,
      // Inside a ScrollView: keep the drag once it has started.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => move(e.nativeEvent.locationX),
      onPanResponderMove: (e) => move(e.nativeEvent.locationX),
      onPanResponderRelease: (e) => {
        onSeek(at(e.nativeEvent.locationX));
        setDrag(null);
        onDragging?.(null);
      },
      onPanResponderTerminate: () => {
        setDrag(null);
        onDragging?.(null);
      },
    });
  }, [usable, width, duration, onSeek, onDragging]);

  const shown = drag ?? position;
  const fraction = duration > 0 ? Math.min(1, Math.max(0, shown / duration)) : 0;

  return (
    <View
      {...responder.panHandlers}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={styles.hit}
      accessibilityRole="adjustable"
      accessibilityLabel="Position in the recording"
      accessibilityValue={{ min: 0, max: Math.round(duration), now: Math.round(shown) }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => {
        if (!usable) return;
        const step = e.nativeEvent.actionName === "increment" ? 15 : -15;
        onSeek(Math.min(duration, Math.max(0, position + step)));
      }}
    >
      {/* Touches land on the hit area, not on the bars, so locationX is along the track. */}
      <View pointerEvents="none" style={[styles.track, { backgroundColor: palette.rule }]}>
        <View style={[styles.fill, { width: `${fraction * 100}%`, backgroundColor: palette.ink }]} />
      </View>
      {usable ? (
        <View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              left: fraction * width - THUMB / 2,
              backgroundColor: palette.ink,
              transform: [{ scale: drag !== null ? 1.3 : 1 }],
            },
          ]}
        />
      ) : null}
    </View>
  );
}

const THUMB = 14;

const styles = StyleSheet.create({
  hit: { height: 32, justifyContent: "center" },
  track: { height: 4, borderRadius: 2, overflow: "hidden" },
  fill: { height: 4 },
  thumb: { position: "absolute", top: 16 - THUMB / 2, width: THUMB, height: THUMB, borderRadius: THUMB / 2 },
});
