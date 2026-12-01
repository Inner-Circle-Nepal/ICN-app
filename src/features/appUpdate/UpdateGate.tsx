import Constants from "expo-constants";
import { Linking, Platform, StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/EmptyState";
import { useTheme } from "@/hooks/useTheme";
import { useAppVersionInfo } from "./useAppVersionInfo";
import { isOutdated } from "./version";

/**
 * "Please update": covers the whole app when this version is older than the
 * oldest one the site still supports (after a breaking change on our side,
 * such as moving the database). Asked at launch and again on returning to
 * the app after an hour (useAppVersionInfo). No way past it, but only a
 * definite answer from the site shows it: offline, or anything unreadable,
 * and the app carries on.
 */
export function UpdateGate() {
  const { palette } = useTheme();
  const platform = Platform.OS === "android" || Platform.OS === "ios" ? Platform.OS : null;
  const installed = Constants.expoConfig?.version ?? null;

  const { data } = useAppVersionInfo();

  if (!platform || !data || !isOutdated(installed, data.minVersion[platform])) return null;

  const storeUrl = data.storeUrl[platform];
  return (
    <View
      style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: palette.paper }]}
      accessibilityViewIsModal
    >
      <EmptyState
        kicker="Update needed"
        title="Please update the app"
        description={`This version (${installed}) no longer works. Update Inner Circle Nepal from the ${
          platform === "ios" ? "App Store" : "Play Store"
        } to keep reading.`}
        actionLabel="Update"
        onAction={() => void Linking.openURL(storeUrl)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { zIndex: 1000, elevation: 1000, justifyContent: "center" },
});
