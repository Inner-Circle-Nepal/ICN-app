import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Turning an alert off must reach the server before the phone calls it off.
 *
 * Before 2026-12-03 the phone stored "off" first and ignored the server's
 * answer. Offline, Settings said "paused" while the server still sent; and
 * when it was the last alert on, the phone also forgot its push address, so
 * nothing ever retried and the alerts never stopped.
 */

const h = vi.hoisted(() => ({
  prefs: { breaking: true, allNews: false, chautari: false, reminders: false },
  token: "ExponentPushToken[abc]" as string | null,
  serverUp: true,
  unregisterUp: true,
  calls: [] as string[],
}));

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-device", () => ({ isDevice: true }));
vi.mock("expo-constants", () => ({ default: {} }));
vi.mock("@/theme/tokens", () => ({ brandColors: {} }));
vi.mock("@/lib/notifications/module", () => ({
  notificationsModule: () => ({
    getPermissionsAsync: async () => ({ granted: true, status: "granted", canAskAgain: true }),
    setNotificationHandler: () => {},
  }),
}));
vi.mock("@/lib/notifications/tokenEvents", () => ({ emitPushTokenRegistered: () => {} }));
vi.mock("@/lib/storage/secureTokens", () => ({
  getSecurePushToken: async () => h.token,
  setSecurePushToken: async (t: string) => {
    h.token = t;
  },
  clearSecurePushToken: async () => {
    h.token = null;
  },
}));
vi.mock("@/lib/storage/preferences", () => {
  const get = (k: keyof typeof h.prefs) => async () => h.prefs[k];
  const set = (k: keyof typeof h.prefs) => async (v: boolean) => {
    h.prefs[k] = v;
  };
  return {
    getStoredNotificationsPref: get("breaking"),
    getStoredAllNewsNotificationsPref: get("allNews"),
    getStoredChautariNotificationsPref: get("chautari"),
    getStoredReminderNotificationsPref: get("reminders"),
    setStoredNotificationsPref: set("breaking"),
    setStoredAllNewsNotificationsPref: set("allNews"),
    setStoredChautariNotificationsPref: set("chautari"),
    setStoredReminderNotificationsPref: set("reminders"),
  };
});
vi.mock("@/lib/api/pushRegistry", () => {
  const rpc = (name: string) => async () => {
    h.calls.push(name);
    return h.serverUp && (name !== "unregister" || h.unregisterUp);
  };
  return {
    registerPushToken: rpc("register"),
    unregisterPushToken: rpc("unregister"),
    setBreakingPushPreference: rpc("breaking"),
    setAllNewsPushPreference: rpc("allNews"),
    setChautariPushPreference: rpc("chautari"),
    setReminderPushPreference: rpc("reminders"),
  };
});

import {
  ALERTS_OFF_FAILED,
  disableChautariPush,
  disablePushNotifications,
} from "@/lib/notifications/push";

beforeEach(() => {
  h.prefs = { breaking: true, allNews: false, chautari: false, reminders: false };
  h.token = "ExponentPushToken[abc]";
  h.serverUp = true;
  h.unregisterUp = true;
  h.calls = [];
});

describe("turning alerts off", () => {
  it("online: the server is told, then the phone, and the last alert unregisters", async () => {
    const res = await disablePushNotifications();
    expect(res).toMatchObject({ enabled: false });
    expect(res.error).toBeUndefined();
    expect(h.calls).toEqual(["breaking", "unregister"]);
    expect(h.prefs.breaking).toBe(false);
    expect(h.token).toBeNull();
  });

  it("offline: nothing changes and the switch stays on, saying why", async () => {
    h.serverUp = false;
    const res = await disablePushNotifications();
    expect(res).toMatchObject({ enabled: true, error: ALERTS_OFF_FAILED });
    expect(h.prefs.breaking).toBe(true);
    expect(h.token).toBe("ExponentPushToken[abc]");
    expect(h.calls).toEqual(["breaking"]);
  });

  it("keeps the push address when the server couldn't remove it", async () => {
    // The opt-in reached the server, the unregister didn't: the row sends
    // nothing now, and the phone still knows its address.
    h.prefs = { breaking: false, allNews: false, chautari: true, reminders: false };
    h.unregisterUp = false;
    const res = await disableChautariPush();
    expect(res).toMatchObject({ enabled: false });
    expect(h.calls).toEqual(["chautari", "unregister"]);
    expect(h.prefs.chautari).toBe(false);
    expect(h.token).toBe("ExponentPushToken[abc]");
  });

  it("leaves the registration while another alert is still on", async () => {
    h.prefs = { breaking: true, allNews: false, chautari: true, reminders: false };
    const res = await disableChautariPush();
    expect(res).toMatchObject({ enabled: false });
    expect(h.calls).toEqual(["chautari"]);
    expect(h.token).toBe("ExponentPushToken[abc]");
  });
});
