import React, { useEffect } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GestureDetector, GestureHandlerRootView, usePanGesture } from "react-native-gesture-handler";
import Reanimated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useTheme } from "@/hooks/useTheme";
import { spacing } from "@/theme/tokens";
import { ToastHost } from "@/components/Toast";

/** How far the sheet starts below its place when it opens. */
const OPEN_FROM = 320;
/** A drag this far down, or a flick this fast, closes the sheet. */
const CLOSE_DISTANCE = 90;
const CLOSE_VELOCITY = 900;

/**
 * The paper sheet Chautari's menus slide up on: ink rule along the top, a
 * grabber, dimmed room behind. Closes by tapping outside, the back button,
 * or dragging the grabber strip down (a short drag springs back; far enough,
 * or a flick, closes it).
 *
 * Only the grabber strip drags: several sheets scroll inside (the coin shop,
 * request lists), and dragging their content must scroll it, not close the
 * sheet. Movement runs natively (Reanimated + Gesture Handler); a Modal is its
 * own window on Android, so it needs its own GestureHandlerRootView.
 *
 * `withInput` is for a sheet holding a text field: the sheet rises above the
 * keyboard, and its content scrolls when the keyboard leaves too little room.
 */
export function BottomSheet({
  visible,
  onClose,
  children,
  withInput = false,
}: {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  withInput?: boolean;
}) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const offset = useSharedValue(OPEN_FROM);

  useEffect(() => {
    if (!visible) return;
    offset.set(OPEN_FROM);
    offset.set(withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) }));
  }, [visible, offset]);

  const drag = usePanGesture({
    // Only downward drags take over; sideways or upward ones are left alone.
    activeOffsetY: [-1000, 8],
    failOffsetX: [-20, 20],
    onUpdate: (e) => {
      "worklet";
      offset.set(Math.max(0, e.translationY));
    },
    onDeactivate: (e) => {
      "worklet";
      if (e.translationY > CLOSE_DISTANCE || e.velocityY > CLOSE_VELOCITY) {
        offset.set(
          withTiming(OPEN_FROM * 2, { duration: 180 }, (finished) => {
            if (finished) scheduleOnRN(onClose);
          }),
        );
      } else {
        offset.set(withSpring(0, { damping: 18, stiffness: 220 }));
      }
    },
  });

  const sheetMotion = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() }] }));

  if (!visible) return null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.root}>
        <KeyboardAvoidingView
          style={styles.frame}
          behavior={withInput && Platform.OS === "ios" ? "padding" : undefined}
          enabled={withInput}
        >
          <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
          <Reanimated.View
            style={[
              styles.sheet,
              {
                backgroundColor: palette.paper,
                borderTopColor: palette.ink,
                paddingBottom: Math.max(20, insets.bottom + 8),
              },
              sheetMotion,
            ]}
          >
            <GestureDetector gesture={drag}>
              <View style={styles.handleZone}>
                <View style={[styles.grabber, { backgroundColor: palette.rule2 }]} />
              </View>
            </GestureDetector>
            {withInput ? (
              <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
                {children}
              </ScrollView>
            ) : (
              children
            )}
          </Reanimated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
      <ToastHost />
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  // The sheet sits in the flow at the bottom, so the keyboard-avoiding
  // padding below it lifts it.
  frame: { flex: 1, justifyContent: "flex-end" },
  backdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.35)",
  },
  sheet: {
    maxHeight: "80%",
    paddingHorizontal: spacing.gutter,
    paddingTop: 0,
    borderTopWidth: 2,
  },
  // The whole width of the sheet's top edge is the drag handle (a bigger
  // target than the grabber line itself).
  handleZone: {
    marginHorizontal: -spacing.gutter,
    paddingTop: 10,
    paddingBottom: 16,
    alignItems: "center",
  },
  grabber: {
    width: 42,
    height: 4,
    borderRadius: 2,
  },
});
