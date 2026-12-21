import { useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { useTheme } from "@/hooks/useTheme";
import { fontFamilies } from "@/theme/tokens";
import type { PostPhoto } from "@/lib/api/posts";

/**
 * A post's photos: one at its own shape (kept between tall and wide), two
 * side by side, three as one large and two small, four as a square grid.
 * Tapping one opens them full screen, swiped through.
 */
export function PostPhotos({ photos }: { photos: PostPhoto[] }) {
  const { palette } = useTheme();
  const [open, setOpen] = useState<number | null>(null);
  if (photos.length === 0) return null;

  const tile = (i: number, style: object) => (
    <Pressable
      key={photos[i].url}
      onPress={() => setOpen(i)}
      accessibilityRole="imagebutton"
      accessibilityLabel={`Photo ${i + 1} of ${photos.length}`}
      style={[style, { backgroundColor: palette.paper2 }]}
    >
      <Image source={{ uri: photos[i].url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
    </Pressable>
  );

  let grid: React.ReactNode;
  if (photos.length === 1) {
    const p = photos[0];
    const ratio = p.width > 0 && p.height > 0 ? p.width / p.height : 4 / 3;
    grid = tile(0, { width: "100%", aspectRatio: Math.min(1.9, Math.max(0.8, ratio)) });
  } else if (photos.length === 2) {
    grid = (
      <View style={styles.row}>
        {tile(0, styles.half)}
        {tile(1, styles.half)}
      </View>
    );
  } else if (photos.length === 3) {
    grid = (
      <View style={[styles.row, styles.three]}>
        {tile(0, styles.big)}
        <View style={styles.column}>
          {tile(1, styles.small)}
          {tile(2, styles.small)}
        </View>
      </View>
    );
  } else {
    grid = (
      <View style={styles.column}>
        <View style={styles.row}>
          {tile(0, styles.half)}
          {tile(1, styles.half)}
        </View>
        <View style={styles.row}>
          {tile(2, styles.half)}
          {tile(3, styles.half)}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      {grid}
      <PhotoViewer photos={photos} start={open} onClose={() => setOpen(null)} />
    </View>
  );
}

function PhotoViewer({ photos, start, onClose }: { photos: PostPhoto[]; start: number | null; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  return (
    <Modal visible={start !== null} onRequestClose={onClose} animationType="fade" transparent statusBarTranslucent>
      <View style={styles.viewer}>
        {start !== null ? (
          <FlatList
            data={photos}
            horizontal
            pagingEnabled
            initialScrollIndex={start}
            getItemLayout={(_d, i) => ({ length: width, offset: width * i, index: i })}
            keyExtractor={(p) => p.url}
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
            onLayout={() => setIndex(start)}
            renderItem={({ item }) => (
              <Image source={{ uri: item.url }} style={{ width, height }} contentFit="contain" />
            )}
          />
        ) : null}
        <View style={[styles.viewerBar, { top: insets.top + 8 }]}>
          <Text style={styles.viewerCount}>{photos.length > 1 ? `${index + 1} / ${photos.length}` : ""}</Text>
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
            <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
              <Path d="M6 6l12 12M18 6L6 18" stroke="#fff" strokeWidth={2} strokeLinecap="round" />
            </Svg>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const GAP = 3;
const styles = StyleSheet.create({
  wrap: { marginTop: 10, borderRadius: 10, overflow: "hidden" },
  row: { flexDirection: "row", gap: GAP },
  column: { flex: 1, gap: GAP },
  half: { flex: 1, aspectRatio: 1 },
  three: { aspectRatio: 1.5 },
  big: { flex: 2 },
  small: { flex: 1 },
  viewer: { flex: 1, backgroundColor: "#000" },
  viewerBar: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  viewerCount: { color: "#fff", fontFamily: fontFamilies.sansMedium, fontSize: 13 },
});
