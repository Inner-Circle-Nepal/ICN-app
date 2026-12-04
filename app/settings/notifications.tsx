import React, { useEffect, useRef, useState } from "react";
import { Switch, Text, View } from "react-native";
import { useTheme } from "@/hooks/useTheme";
import {
  disableAllNewsPush,
  disableChautariPush,
  disablePushNotifications,
  disableReminderPush,
  enableAllNewsPush,
  enableChautariPush,
  enablePushNotifications,
  enableReminderPush,
  getAllNewsPushState,
  getChautariPushState,
  getPushNotificationState,
  getReminderPushState,
} from "@/lib/notifications/push";
import { usePushNudge } from "@/features/pushNudge/context";
import { ErrorMessage } from "@/components/ErrorMessage";
import { SettingsFrame } from "@/features/settings/SettingsFrame";
import { settingsStyles as styles } from "@/features/settings/styles";

/** The four alert switches. */
type AlertSwitch = "breaking" | "allNews" | "chautari" | "reminders";

/**
 * Settings → Notifications: breaking news, all news, Chautari, reminders.
 *
 * Opening this screen counts as having seen the "alerts are off" nudge (the
 * red dot on the You tab and on ⚙), as tapping its arrow did when Settings
 * was one long page.
 */
export default function NotificationSettingsScreen() {
  const { palette } = useTheme();
  const { markNotificationsInteracted } = usePushNudge();
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [notifStatusMessage, setNotifStatusMessage] = useState<string | null>(
    null,
  );
  const [allNewsEnabled, setAllNewsEnabled] = useState(false);
  const [allNewsStatusMessage, setAllNewsStatusMessage] = useState<
    string | null
  >(null);
  const [chautariEnabled, setChautariEnabled] = useState(false);
  const [chautariStatusMessage, setChautariStatusMessage] = useState<
    string | null
  >(null);
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [reminderStatusMessage, setReminderStatusMessage] = useState<
    string | null
  >(null);
  /* A switch that could not be turned off (offline): it stays on and says why. */
  const [alertsError, setAlertsError] = useState<{
    which: AlertSwitch;
    message: string;
  } | null>(null);

  useEffect(() => {
    markNotificationsInteracted();
    void (async () => {
      const state = await getPushNotificationState();
      setNotificationsEnabled(state.enabled);
      if (state.statusNote) {
        setNotifStatusMessage(state.statusNote);
      }
      const allNews = await getAllNewsPushState();
      setAllNewsEnabled(allNews.enabled);
      const chautari = await getChautariPushState();
      setChautariEnabled(chautari.enabled);
      const reminder = await getReminderPushState();
      setReminderEnabled(reminder.enabled);
    })();
  }, [markNotificationsInteracted]);

  /*
   * The alert switches move the moment they're tapped; the requests behind
   * them (permission, push address, the server) can take a second or two.
   * Each handler then sets the real outcome, flipping the switch back with a
   * reason if it didn't happen. Taps on a switch whose request is still out
   * are ignored, so one tap is one request.
   */
  const switchesInFlight = useRef(new Set<AlertSwitch>());

  const handleToggleNotifications = async (nextValue: boolean) => {
    setNotifStatusMessage(null);
    setAlertsError(null);
    markNotificationsInteracted();
    if (nextValue) {
      const res = await enablePushNotifications();
      setNotificationsEnabled(res.enabled);
      if (res.enabled) {
        setNotifStatusMessage(
          res.statusNote ?? "Breaking-news alerts enabled for this device.",
        );
      } else {
        setNotifStatusMessage(
          res.statusNote ?? "Notification permission was not granted.",
        );
      }
    } else {
      // Breaking news only: Chautari alerts and reminders keep their own
      // switches and the phone stays registered for them.
      const res = await disablePushNotifications();
      if (res.error) {
        setNotificationsEnabled(true);
        setAlertsError({ which: "breaking", message: res.error });
        return;
      }
      setNotificationsEnabled(false);
      setNotifStatusMessage("Breaking-news alerts paused.");
    }
  };

  const handleToggleAllNews = async (nextValue: boolean) => {
    setAllNewsStatusMessage(null);
    setAlertsError(null);
    markNotificationsInteracted();
    if (nextValue) {
      const res = await enableAllNewsPush();
      setAllNewsEnabled(res.enabled);
      setAllNewsStatusMessage(
        res.statusNote ??
          (res.enabled
            ? "You'll get every new story. Breaking news comes once, not twice."
            : "Notification permission was not granted."),
      );
    } else {
      // The breaking switch keeps its own setting and applies again.
      const res = await disableAllNewsPush();
      if (res.error) {
        setAllNewsEnabled(true);
        setAlertsError({ which: "allNews", message: res.error });
        return;
      }
      setAllNewsEnabled(false);
      setAllNewsStatusMessage(
        notificationsEnabled
          ? "All news paused. You'll still get breaking news."
          : "All news paused.",
      );
    }
  };

  const handleToggleChautari = async (nextValue: boolean) => {
    setChautariStatusMessage(null);
    setAlertsError(null);
    markNotificationsInteracted();
    if (nextValue) {
      const res = await enableChautariPush();
      setChautariEnabled(res.enabled);
      setChautariStatusMessage(
        res.statusNote ??
          (res.enabled
            ? "Chautari alerts on for the people you chose to hear from."
            : "Notification permission was not granted."),
      );
    } else {
      const res = await disableChautariPush();
      if (res.error) {
        setChautariEnabled(true);
        setAlertsError({ which: "chautari", message: res.error });
        return;
      }
      setChautariEnabled(false);
      setChautariStatusMessage("Chautari alerts paused.");
    }
  };

  const handleToggleReminders = async (nextValue: boolean) => {
    setReminderStatusMessage(null);
    setAlertsError(null);
    markNotificationsInteracted();
    if (nextValue) {
      const res = await enableReminderPush();
      setReminderEnabled(res.enabled);
      setReminderStatusMessage(
        res.statusNote ??
          (res.enabled
            ? "Reminders enabled. We skip them when you've been reading anyway."
            : "Notification permission was not granted."),
      );
    } else {
      const res = await disableReminderPush();
      if (res.error) {
        setReminderEnabled(true);
        setAlertsError({ which: "reminders", message: res.error });
        return;
      }
      setReminderEnabled(false);
      setReminderStatusMessage("Reminders paused.");
    }
  };

  const shownSwitch: Record<AlertSwitch, (value: boolean) => void> = {
    breaking: setNotificationsEnabled,
    allNews: setAllNewsEnabled,
    chautari: setChautariEnabled,
    reminders: setReminderEnabled,
  };
  const applySwitch: Record<AlertSwitch, (next: boolean) => Promise<void>> = {
    breaking: handleToggleNotifications,
    allNews: handleToggleAllNews,
    chautari: handleToggleChautari,
    reminders: handleToggleReminders,
  };
  const toggleAlert = async (which: AlertSwitch, nextValue: boolean) => {
    if (switchesInFlight.current.has(which)) return;
    switchesInFlight.current.add(which);
    shownSwitch[which](nextValue);
    try {
      await applySwitch[which](nextValue);
    } catch {
      shownSwitch[which](!nextValue);
    } finally {
      switchesInFlight.current.delete(which);
    }
  };

  return (
    <SettingsFrame title="Notifications">
      <View
        style={[
          styles.switchRow,
          { borderBottomColor: palette.rule },
        ]}
      >
        <View style={styles.switchTextCol}>
          {!notificationsEnabled && !allNewsEnabled ? (
            <Text style={[styles.hintKicker, { color: palette.red }]}>
              Enable · नयाँ
            </Text>
          ) : null}
          <Text style={[styles.settingTitle, { color: palette.ink }]}>
            Breaking News Push Alerts
          </Text>
          <Text style={[styles.settingDesc, { color: palette.quiet }]}>
            Receive major breaking dispatches and investigative releases. We
            never send promotional notifications.
          </Text>
          {allNewsEnabled ? (
            <Text style={[styles.notifFeedback, { color: palette.ink2 }]}>
              Included in All news.
            </Text>
          ) : notifStatusMessage ? (
            <Text
              style={[styles.notifFeedback, { color: palette.ink2 }]}
            >
              {notifStatusMessage}
            </Text>
          ) : null}
          {alertsError?.which === "breaking" ? (
            <ErrorMessage compact message={alertsError.message} style={styles.alertsError} />
          ) : null}
        </View>
        <Switch
          value={notificationsEnabled || allNewsEnabled}
          disabled={allNewsEnabled}
          onValueChange={(val) => void toggleAlert("breaking", val)}
          trackColor={{ false: palette.rule2, true: palette.ink }}
          thumbColor={palette.paper}
        />
      </View>

      <View style={[styles.switchRow, { borderBottomColor: palette.rule }]}>
        <View style={styles.switchTextCol}>
          <Text style={[styles.settingTitle, { color: palette.ink }]}>
            All News
          </Text>
          <Text style={[styles.settingDesc, { color: palette.quiet }]}>
            A notification for every story we publish, several a day.
            Includes breaking news, so you won&apos;t get those twice.
          </Text>
          {allNewsStatusMessage ? (
            <Text style={[styles.notifFeedback, { color: palette.ink2 }]}>
              {allNewsStatusMessage}
            </Text>
          ) : null}
          {alertsError?.which === "allNews" ? (
            <ErrorMessage compact message={alertsError.message} style={styles.alertsError} />
          ) : null}
        </View>
        <Switch
          value={allNewsEnabled}
          onValueChange={(val) => void toggleAlert("allNews", val)}
          trackColor={{ false: palette.rule2, true: palette.ink }}
          thumbColor={palette.paper}
        />
      </View>

      <View style={[styles.switchRow, { borderBottomColor: palette.rule }]}>
        <View style={styles.switchTextCol}>
          <Text style={[styles.settingTitle, { color: palette.ink }]}>
            Chautari — People You Follow
          </Text>
          <Text style={[styles.settingDesc, { color: palette.quiet }]}>
            When someone you chose to hear from goes live or invites you to a
            room. Pick who on each person&apos;s profile; this switch pauses
            them all.
          </Text>
          {chautariStatusMessage ? (
            <Text style={[styles.notifFeedback, { color: palette.ink2 }]}>
              {chautariStatusMessage}
            </Text>
          ) : null}
          {alertsError?.which === "chautari" ? (
            <ErrorMessage compact message={alertsError.message} style={styles.alertsError} />
          ) : null}
        </View>
        <Switch
          value={chautariEnabled}
          onValueChange={(val) => void toggleAlert("chautari", val)}
          trackColor={{ false: palette.rule2, true: palette.ink }}
          thumbColor={palette.paper}
        />
      </View>

      <View style={[styles.switchRow, { borderBottomColor: palette.rule }]}>
        <View style={styles.switchTextCol}>
          <Text style={[styles.settingTitle, { color: palette.ink }]}>
            Weekly Reminders
          </Text>
          <Text style={[styles.settingDesc, { color: palette.quiet }]}>
            An occasional morning nudge, only if you haven&apos;t opened the
            app in a few days.
          </Text>
          {reminderStatusMessage ? (
            <Text style={[styles.notifFeedback, { color: palette.ink2 }]}>
              {reminderStatusMessage}
            </Text>
          ) : null}
          {alertsError?.which === "reminders" ? (
            <ErrorMessage compact message={alertsError.message} style={styles.alertsError} />
          ) : null}
        </View>
        <Switch
          value={reminderEnabled}
          onValueChange={(val) => void toggleAlert("reminders", val)}
          trackColor={{ false: palette.rule2, true: palette.ink }}
          thumbColor={palette.paper}
        />
      </View>

    </SettingsFrame>
  );
}
