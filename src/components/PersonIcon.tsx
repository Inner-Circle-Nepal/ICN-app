import React from "react";
import Svg, { Circle, Path } from "react-native-svg";

/** A person outline: the signed-out stand-in for a reader's photo. */
export function PersonIcon({
  color,
  size = 28,
  strokeWidth = 1.7,
}: {
  color: string;
  size?: number;
  strokeWidth?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={8} r={4} stroke={color} strokeWidth={strokeWidth} />
      <Path
        d="M4.5 20.5c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}
