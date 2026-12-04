import React, { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useAuth, useUser } from "@clerk/expo";
import { useTheme } from "@/hooks/useTheme";
import { fontFamilies } from "@/theme/tokens";
import { isClerkConfigured } from "@/constants/config";
import { subscribeToNewsletter } from "@/lib/api/newsletter";
import { useMyProfile } from "@/features/profile/useMyProfile";
import { useToast } from "@/components/Toast";
import { ErrorMessage } from "@/components/ErrorMessage";
import { NewsletterBox } from "@/components/NewsletterBox";
import { SettingsFrame } from "@/features/settings/SettingsFrame";
import { settingsStyles } from "@/features/settings/styles";

/**
 * Settings → The briefing: the weekday newsletter, in one place. Signed in,
 * one tap subscribes the sign-in address (this used to be on the profile
 * screen); the form below takes any other address, and is all a signed-out
 * reader sees. Both go to the same list through `/api/newsletter`.
 */
export default function BriefingSettingsScreen() {
  return (
    <SettingsFrame title="The briefing">
      {isClerkConfigured ? <OneTap /> : null}
      <View style={settingsStyles.newsletterWrap}>
        <NewsletterBox source="mobile-settings" />
      </View>
    </SettingsFrame>
  );
}

function OneTap() {
  const { palette } = useTheme();
  const toast = useToast();
  const { isSignedIn } = useAuth();
  const { user } = useUser();
  const { profile } = useMyProfile();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const email = user?.primaryEmailAddress?.emailAddress ?? null;
  if (!isSignedIn || !email) return null;

  const join = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await subscribeToNewsletter({
      email,
      name: profile?.display_name ?? undefined,
      source: "mobile-profile",
    });
    if (result.ok) toast.show({ icon: "check", message: result.message });
    else setError(result.message);
    setBusy(false);
  };

  return (
    <View style={styles.wrap}>
      <Text style={[styles.hint, { color: palette.quiet }]}>
        One email each weekday morning, Kathmandu time. We send a confirmation first, and every
        briefing carries a one-tap unsubscribe link.
      </Text>
      <Pressable
        onPress={() => void join()}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={`Email me the briefing at ${email}`}
        style={({ pressed }) => [styles.button, { backgroundColor: palette.ink }, pressed && styles.pressed]}
      >
        {busy ? (
          <ActivityIndicator size="small" color={palette.paper} />
        ) : (
          <Text style={[styles.buttonText, { color: palette.paper }]}>Email me the briefing</Text>
        )}
      </Pressable>
      <Text style={[styles.to, { color: palette.quiet }]} numberOfLines={1}>
        to {email}
      </Text>
      {error ? <ErrorMessage compact message={error} style={styles.error} /> : null}
      <Text style={[styles.or, { color: palette.quiet }]}>Or use another address:</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 18 },
  hint: { fontFamily: fontFamilies.sansRegular, fontSize: 13, lineHeight: 19 },
  button: { marginTop: 16, paddingVertical: 13, alignItems: "center", minHeight: 46, justifyContent: "center" },
  buttonText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 12,
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  to: { fontFamily: fontFamilies.sansRegular, fontSize: 12.5, marginTop: 8, textAlign: "center" },
  error: { marginTop: 10 },
  or: { fontFamily: fontFamilies.sansMedium, fontSize: 12, marginTop: 26 },
  pressed: { opacity: 0.75 },
});
