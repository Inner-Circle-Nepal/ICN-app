import React from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { isClerkConfigured } from "@/constants/config";
import { useMyProfile } from "@/features/profile/useMyProfile";
import { PersonIcon } from "./PersonIcon";

const SIZE = 26;

/**
 * The You tab's icon: the reader's photo, ringed in ink when the tab is
 * selected; a person outline when signed out or without a photo.
 * `useMyProfile` calls Clerk, so builds without Clerk get the outline from a
 * component that never calls it.
 */
export function YouTabIcon({ color, active }: { color: string; active: boolean }) {
  if (!isClerkConfigured) return <Outline color={color} active={active} />;
  return <YouTabIconActive color={color} active={active} />;
}

function YouTabIconActive({ color, active }: { color: string; active: boolean }) {
  const { profile } = useMyProfile();
  const url = profile?.avatar_url;
  if (!url) return <Outline color={color} active={active} />;
  return (
    <View style={[styles.ring, { borderColor: active ? color : "transparent" }]}>
      <Image source={{ uri: url }} style={styles.photo} contentFit="cover" transition={120} />
    </View>
  );
}

function Outline({ color, active }: { color: string; active: boolean }) {
  return <PersonIcon color={color} size={24} strokeWidth={active ? 2.2 : 1.7} />;
}

const styles = StyleSheet.create({
  ring: {
    width: SIZE + 4,
    height: SIZE + 4,
    borderRadius: (SIZE + 4) / 2,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  photo: { width: SIZE - 2, height: SIZE - 2, borderRadius: (SIZE - 2) / 2 },
});
