import { Platform } from "react-native";

import { brandColors } from "@/theme/tokens";
import { notificationsModule } from "./module";

/**
 * Notifications the phone makes itself, with no server: alerts from the
 * Chautari room the reader is in (raised hands, @mentions; see
 * `src/features/chautari/roomAlerts.ts`).
 *
 * They need the same permission as push. Without it they're skipped
 * silently: the room still shows everything when the reader comes back.
 * Tapping one opens `path` through the root layout's notification listener,
 * like a push (`data.path`).
 */

/** Android channel for room alerts. A channel's settings are the reader's once made. */
const ROOM_CHANNEL = "chautari-room";

let channelReady: Promise<void> | null = null;

function ensureRoomChannel(): Promise<void> {
  const N = notificationsModule();
  if (!N || Platform.OS !== "android") return Promise.resolve();
  channelReady ??= N.setNotificationChannelAsync(ROOM_CHANNEL, {
    name: "Chautari: your room",
    description: "Raised hands and mentions in the room you're in, while the app is in the background",
    importance: N.AndroidImportance.HIGH,
    lightColor: brandColors.icn700,
    vibrationPattern: [0, 120, 80, 120],
  })
    .then(() => undefined)
    .catch(() => {
      channelReady = null;
    });
  return channelReady;
}

/**
 * Make sure room alerts can show, asking the reader if they haven't been
 * asked. Called when they turn an alert on (the room's hands bell): asked
 * only by the people it affects, when it affects them. `false` when the
 * answer is no, or the system won't ask again (Settings can fix that).
 */
export async function allowRoomAlerts(): Promise<boolean> {
  const N = Platform.OS !== "web" ? notificationsModule() : null;
  if (!N) return false;
  try {
    // Android 13 asks only once the app has a channel.
    await ensureRoomChannel();
    const current = await N.getPermissionsAsync();
    if (current.granted) return true;
    if (!current.canAskAgain) return false;
    return (await N.requestPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

/**
 * Show a notification now. `id` replaces an earlier one with the same id
 * (one hands alert per room, kept current). Never throws.
 */
export async function showRoomAlert(alert: {
  id: string;
  title: string;
  body: string;
  path: string;
}): Promise<void> {
  const N = Platform.OS !== "web" ? notificationsModule() : null;
  if (!N) return;
  try {
    if (!(await N.getPermissionsAsync()).granted) return;
    await ensureRoomChannel();
    await N.scheduleNotificationAsync({
      identifier: alert.id,
      content: {
        title: alert.title,
        body: alert.body,
        data: { path: alert.path },
        sound: true,
      },
      trigger: Platform.OS === "android" ? { channelId: ROOM_CHANNEL } : null,
    });
  } catch {
    /* A missed alert is not worth an error: the room shows it on return. */
  }
}

/** Take alerts off the shade (the reader is back, or left the room). Never throws. */
export async function dismissRoomAlerts(ids: readonly string[]): Promise<void> {
  const N = Platform.OS !== "web" ? notificationsModule() : null;
  if (!N) return;
  await Promise.all(ids.map((id) => N.dismissNotificationAsync(id).catch(() => undefined)));
}
