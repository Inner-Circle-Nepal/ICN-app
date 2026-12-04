import React, { useEffect, useRef } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import Reanimated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * A short spring when `trigger` changes (saved, followed): the control
 * answers the tap visibly, not only by changing colour. Never on the first
 * render, so lists don't bounce as they appear. Native (Reanimated).
 */
export function Pop({
  trigger,
  children,
  style,
}: {
  trigger: unknown;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const scale = useSharedValue(1);
  const seen = useRef(trigger);

  useEffect(() => {
    if (seen.current === trigger) return;
    seen.current = trigger;
    scale.set(
      withSequence(
        withTiming(1.22, { duration: 110 }),
        withSpring(1, { damping: 9, stiffness: 260 }),
      ),
    );
  }, [trigger, scale]);

  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return <Reanimated.View style={[style, animated]}>{children}</Reanimated.View>;
}
