import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { fontFamilies } from "@/theme/tokens";

/**
 * The room's help overlay: the ⓘ in the top bar dims the room and labels
 * every control on screen with what it does, all at once, each joined to its
 * control by a line. Nothing underneath can be pressed until "Got it" (or
 * Android's Back) closes it.
 *
 * Controls take part by passing `targets.ref(id)` as their `ref`; the
 * overlay measures them when it opens and labels only the ones on screen,
 * so each role sees its own controls.
 */

export type HelpId =
  | "back"
  | "record"
  | "bell"
  | "lock"
  | "share"
  | "leave"
  | "hands"
  | "clap"
  | "react"
  | "gift"
  | "mic"
  | "hand";

export interface HelpItem {
  id: HelpId;
  title: string;
  text: string;
}

/** A mounted view (React Native's element type for `View` refs). */
type ViewNode = React.ComponentRef<typeof View>;
type Node = ViewNode | null;

export interface HelpTargets {
  /** A stable callback ref for the control `id`. */
  ref: (id: HelpId) => (node: Node) => void;
  get: (id: HelpId) => ViewNode | undefined;
}

export function useHelpTargets(): HelpTargets {
  return useMemo(() => {
    const nodes = new Map<HelpId, ViewNode>();
    const refs = new Map<HelpId, (node: Node) => void>();
    return {
      ref(id) {
        let r = refs.get(id);
        if (!r) {
          r = (node) => {
            if (node) nodes.set(id, node);
            else nodes.delete(id);
          };
          refs.set(id, r);
        }
        return r;
      },
      get: (id) => nodes.get(id),
    };
  }, []);
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Placed {
  item: HelpItem;
  rect: Rect;
  /** Labels extend down from the top bar, up from the bottom bar. */
  down: boolean;
  /** 0 is the row nearest the controls. */
  level: number;
  left: number;
  width: number;
  align: "left" | "right";
}

const MARGIN = 16;
const GAP_FROM_CONTROLS = 18;
const LEVEL_GAP = 12;

/**
 * The ring hugs the control itself, not its tap area: a circle round an icon
 * button (just outside a round one's own border), a pill round a word.
 */
function ringAround(r: Rect) {
  const d = Math.min(r.w, r.h) + 2;
  const width = r.w > r.h ? r.w + 12 : d;
  return {
    left: r.x + r.w / 2 - width / 2,
    top: r.y + r.h / 2 - d / 2,
    width,
    height: d,
    borderRadius: d / 2,
  };
}

/**
 * Where each label goes. Within the top bar (and likewise the bottom bar) the
 * control at the far left gets the farthest row and runs rightwards; the rest
 * run leftwards from their control, the leftmost on the nearest row. That way
 * no label crosses another control's line.
 */
function place(
  items: HelpItem[],
  rects: Map<HelpId, Rect>,
  width: number,
  height: number,
) {
  const placed: Placed[] = [];
  const shown = items.filter((i) => rects.has(i.id));
  for (const down of [true, false]) {
    const group = shown
      .filter((i) => {
        const r = rects.get(i.id)!;
        return r.y + r.h / 2 < height / 2 === down;
      })
      .sort((a, b) => rects.get(a.id)!.x - rects.get(b.id)!.x);
    if (group.length === 0) continue;
    const first = rects.get(group[0].id)!;
    const leftItem = first.x + first.w / 2 < width * 0.25 ? group[0] : null;
    const rest = leftItem ? group.slice(1) : group;
    const leftBound = leftItem ? first.x + first.w / 2 + 14 : MARGIN;
    rest.forEach((item, level) => {
      const r = rects.get(item.id)!;
      const right = Math.min(width - 8, r.x + r.w / 2 + 6);
      placed.push({
        item,
        rect: r,
        down,
        level,
        left: leftBound,
        width: right - leftBound,
        align: "right",
      });
    });
    if (leftItem) {
      const left = Math.max(8, first.x + first.w / 2 - 6);
      placed.push({
        item: leftItem,
        rect: first,
        down,
        level: rest.length,
        left,
        width: width - MARGIN - left,
        align: "left",
      });
    }
  }
  return placed;
}

export function RoomHelpOverlay({
  items,
  targets,
  onClose,
}: {
  items: HelpItem[];
  targets: HelpTargets;
  onClose: () => void;
}) {
  const rootRef = useRef<ViewNode>(null);
  const [frame, setFrame] = useState<{
    width: number;
    height: number;
    rects: Map<HelpId, Rect>;
  } | null>(null);
  const [heights, setHeights] = useState<Partial<Record<HelpId, number>>>({});
  const [middleHeight, setMiddleHeight] = useState(0);

  // Android's Back closes the overlay, not the room.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  // Measure every control against the overlay once it is laid out.
  const measure = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    rootRef.current?.measureInWindow((rx, ry) => {
      void Promise.all(
        items.map(
          (item) =>
            new Promise<[HelpId, Rect] | null>((resolve) => {
              const node = targets.get(item.id);
              if (!node) return resolve(null);
              node.measureInWindow((x, y, w, h) =>
                resolve(
                  w > 0 && h > 0
                    ? [item.id, { x: x - rx, y: y - ry, w, h }]
                    : null,
                ),
              );
            }),
        ),
      ).then((found) => {
        const rects = new Map<HelpId, Rect>();
        for (const f of found) if (f) rects.set(f[0], f[1]);
        setFrame({ width, height, rects });
      });
    });
  };

  const placed = useMemo(
    () => (frame ? place(items, frame.rects, frame.width, frame.height) : []),
    [frame, items],
  );
  const ready =
    frame !== null &&
    middleHeight > 0 &&
    placed.every((p) => heights[p.item.id] !== undefined);

  // Each label's top, stacked row by row away from its bar.
  const tops = new Map<HelpId, number>();
  let topsEnd = 0;
  let bottomsStart = frame?.height ?? 0;
  if (ready && frame) {
    for (const down of [true, false]) {
      const group = placed
        .filter((p) => p.down === down)
        .sort((a, b) => a.level - b.level);
      if (group.length === 0) continue;
      const edge = down
        ? Math.max(...group.map((p) => p.rect.y + p.rect.h)) + GAP_FROM_CONTROLS
        : Math.min(...group.map((p) => p.rect.y)) - GAP_FROM_CONTROLS;
      let cursor = edge;
      for (const p of group) {
        const h = heights[p.item.id] ?? 0;
        if (down) {
          tops.set(p.item.id, cursor);
          cursor += h + LEVEL_GAP;
        } else {
          cursor -= h;
          tops.set(p.item.id, cursor);
          cursor -= LEVEL_GAP;
        }
      }
      if (down) topsEnd = cursor;
      else bottomsStart = cursor;
    }
  }
  const middleTop = Math.max(
    topsEnd,
    (topsEnd + bottomsStart - middleHeight) / 2,
  );

  return (
    <Animated.View
      entering={FadeIn.duration(160)}
      style={[StyleSheet.absoluteFill, styles.scrim]}
      // Swallows every touch: the room underneath can't be pressed.
      onStartShouldSetResponder={() => true}
      accessibilityViewIsModal
    >
      <View
        ref={rootRef}
        onLayout={measure}
        style={StyleSheet.absoluteFill}
        pointerEvents="box-none"
      >
        {/*
         * The dimming, with a hole at each ring so the controls themselves
         * stay at full brightness. Until they're measured, it's all dim.
         */}
        {frame ? (
          <Svg
            width={frame.width}
            height={frame.height}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          >
            <Path
              d={scrimPath(
                frame.width,
                frame.height,
                ready ? placed.map((p) => ringAround(p.rect)) : [],
              )}
              fill={SCRIM}
              fillRule="evenodd"
            />
          </Svg>
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: SCRIM }]} />
        )}
        {placed.map((p) => {
          const top = tops.get(p.item.id);
          const cx = p.rect.x + p.rect.w / 2;
          const ring = ringAround(p.rect);
          const h = heights[p.item.id] ?? 0;
          const line =
            top === undefined
              ? null
              : p.down
                ? {
                    top: ring.top + ring.height,
                    height: top - (ring.top + ring.height),
                  }
                : { top: top + h, height: ring.top - (top + h) };
          return (
            <React.Fragment key={p.item.id}>
              <View
                pointerEvents="none"
                style={[styles.ring, ring, { opacity: ready ? 1 : 0 }]}
              />
              {line && line.height > 0 ? (
                <View
                  pointerEvents="none"
                  style={[
                    styles.line,
                    { left: cx - 0.75, top: line.top, height: line.height },
                  ]}
                />
              ) : null}
              <View
                onLayout={(e) => {
                  const height = e.nativeEvent.layout.height;
                  setHeights((prev) =>
                    prev[p.item.id] === height
                      ? prev
                      : { ...prev, [p.item.id]: height },
                  );
                }}
                style={[
                  styles.label,
                  {
                    left: p.left,
                    width: p.width,
                    top: top ?? 0,
                    opacity: ready ? 1 : 0,
                    alignItems: p.align === "right" ? "flex-end" : "flex-start",
                  },
                ]}
                accessible
                accessibilityLabel={`${p.item.title}. ${p.item.text}`}
              >
                <Text style={styles.title}>{p.item.title}</Text>
                <Text style={[styles.text, { textAlign: p.align }]}>
                  {p.item.text}
                </Text>
              </View>
            </React.Fragment>
          );
        })}

        <View
          onLayout={(e) => setMiddleHeight(e.nativeEvent.layout.height)}
          style={[styles.middle, { top: middleTop, opacity: ready ? 1 : 0 }]}
        >
          <Text style={styles.heading} accessibilityRole="header">
            What the buttons do
          </Text>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close help"
            style={({ pressed }) => [
              styles.close,
              pressed && styles.closePressed,
            ]}
          >
            <Text style={styles.closeText}>Got it</Text>
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
}

const INK = "#ffffff";
const SCRIM = "rgba(8, 8, 8, 0.86)";

/** The whole overlay, less a pill-shaped hole for each ring (even-odd fill). */
function scrimPath(width: number, height: number, holes: ReturnType<typeof ringAround>[]) {
  let d = `M0 0H${width}V${height}H0Z`;
  for (const h of holes) {
    const r = h.height / 2;
    const x1 = h.left + r;
    const x2 = h.left + h.width - r;
    d += `M${x1} ${h.top}H${x2}A${r} ${r} 0 0 1 ${x2} ${h.top + h.height}`;
    d += `H${x1}A${r} ${r} 0 0 1 ${x1} ${h.top}Z`;
  }
  return d;
}

const styles = StyleSheet.create({
  scrim: { zIndex: 50, elevation: 50 },
  ring: { position: "absolute", borderWidth: 1.5, borderColor: INK },
  line: {
    position: "absolute",
    width: 1.5,
    backgroundColor: "rgba(255,255,255,0.7)",
  },
  label: { position: "absolute" },
  title: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 11.5,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: INK,
  },
  text: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 3,
    color: "rgba(255,255,255,0.78)",
  },
  middle: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    paddingVertical: 8,
  },
  heading: {
    fontFamily: fontFamilies.serifLight,
    fontSize: 24,
    lineHeight: 29,
    color: INK,
  },
  close: {
    marginTop: 14,
    minHeight: 44,
    paddingHorizontal: 28,
    borderWidth: 1,
    borderColor: INK,
    alignItems: "center",
    justifyContent: "center",
  },
  closePressed: { opacity: 0.6 },
  closeText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 11.5,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: INK,
  },
});
