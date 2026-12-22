import AsyncStorage from "@react-native-async-storage/async-storage";

import { handAlertsOn, setHandAlerts } from "./roomAlerts";

/**
 * The room's hands bell, remembered on this phone for every room the reader
 * runs (the user, 2026-12-22: it should remember for later rooms). The live
 * value is the store in `roomAlerts.ts`; this file only reads it from storage
 * once and writes each change back.
 */

const KEY = "icn-hand-alerts-v1";

let loading: Promise<void> | null = null;
/* Set by a tap before the stored value arrives: the tap wins. */
let changedHere = false;

/** Read the saved bell once per app run. Safe to call often. */
export function loadHandAlerts(): void {
  loading ??= AsyncStorage.getItem(KEY)
    .then((value) => {
      if (!changedHere && value === "on") setHandAlerts(true);
    })
    .catch(() => {
      /* Unreadable storage: the bell stays off. */
    });
}

/** Turn the bell on or off, here and for later rooms. */
export function saveHandAlerts(on: boolean): void {
  changedHere = true;
  setHandAlerts(on);
  AsyncStorage.setItem(KEY, on ? "on" : "off").catch(() => {
    /* Not saved: it still holds until the app closes. */
  });
}


/** Resolves once the saved bell has been read (tests, and anything that must wait for it). */
export function handAlertsLoaded(): Promise<void> {
  return loading ?? Promise.resolve();
}
