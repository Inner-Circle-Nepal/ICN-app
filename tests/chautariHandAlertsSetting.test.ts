import { beforeEach, describe, expect, it, vi } from "vitest";

const store: Record<string, string> = {};
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: vi.fn(async (key: string) => store[key] ?? null),
    setItem: vi.fn(async (key: string, value: string) => {
      store[key] = value;
    }),
  },
}));

/*
 * The room's hands bell is remembered on the phone for later rooms (the
 * user, 2026-12-22). Each test loads fresh modules: the setting is read once
 * per app run.
 */
async function fresh() {
  vi.resetModules();
  const setting = await import("@/features/chautari/handAlertsSetting");
  const alerts = await import("@/features/chautari/roomAlerts");
  return { ...setting, handAlertsOn: alerts.handAlertsOn };
}

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
});

describe("the hands bell, remembered", () => {
  it("is off until turned on", async () => {
    const s = await fresh();
    s.loadHandAlerts();
    await s.handAlertsLoaded();
    expect(s.handAlertsOn()).toBe(false);
  });

  it("comes back on in a later run once turned on", async () => {
    const first = await fresh();
    first.saveHandAlerts(true);
    await Promise.resolve();
    const later = await fresh();
    later.loadHandAlerts();
    await later.handAlertsLoaded();
    expect(later.handAlertsOn()).toBe(true);
  });

  it("stays off in a later run once turned off", async () => {
    const first = await fresh();
    first.saveHandAlerts(true);
    first.saveHandAlerts(false);
    await Promise.resolve();
    const later = await fresh();
    later.loadHandAlerts();
    await later.handAlertsLoaded();
    expect(later.handAlertsOn()).toBe(false);
  });

  it("lets a tap made before the saved value arrives win", async () => {
    store["icn-hand-alerts-v1"] = "on";
    const s = await fresh();
    s.loadHandAlerts();
    s.saveHandAlerts(false);
    await s.handAlertsLoaded();
    expect(s.handAlertsOn()).toBe(false);
  });
});
