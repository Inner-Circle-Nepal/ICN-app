import { Platform } from "react-native";

/**
 * Keeps Chautari audio going in the background on Android.
 *
 * iOS does this through the "audio" background mode in app.json. Android
 * needs a foreground service with an ongoing notification; that service lives
 * in `modules/chautari-audio-service` and is linked into Android builds only.
 * Everywhere else (iOS, web, Expo Go, tests) these calls do nothing.
 */

interface NativeAudioService {
  start(title: string, speaking: boolean): boolean;
  /** Builds from 2026-12-21 on: the media-player card. */
  show?(title: string, line: string, speaking: boolean, micOn: boolean, bannerUrl: string | null): boolean;
  stop(): void;
  addListener?(event: "onAction", fn: (e: { action?: string }) => void): { remove(): void };
}

/** What the reader can do from the tray (Android). */
export type TrayAction = "mute" | "unmute" | "leave";

export interface RoomTray {
  /** The room's title. */
  title: string;
  /** Under it: how the reader is in the room ("Listening live · Sita Sharma"). */
  line: string;
  /** On stage: offers Mute / Unmute. */
  speaking: boolean;
  micOn: boolean;
  /** The room's banner, for the picture; the ICN artwork without one. */
  bannerUrl: string | null;
}

let cached: NativeAudioService | null | undefined;

function native(): NativeAudioService | null {
  if (cached !== undefined) return cached;
  cached = null;
  if (Platform.OS !== "android") return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { requireOptionalNativeModule } = require("expo") as typeof import("expo");
    cached = requireOptionalNativeModule<NativeAudioService>("ChautariAudioService");
  } catch {
    cached = null;
  }
  return cached;
}

/**
 * Show the ongoing notification and keep audio alive. Safe to call again to
 * update it.
 *
 * Never asks for notification permission. On Android 13+ the ongoing card
 * stays hidden until notifications are allowed, but the service, and so the
 * audio, runs either way. Joining a room used to ask here; that spent one of
 * Android's two permission prompts on something the reader did not ask for,
 * before the prompt that matters ("Notify me" after a follow, or Settings).
 * Once permission exists for those reasons, the card simply appears.
 */
export function startBackgroundAudio(tray: RoomTray): void {
  const mod = native();
  if (!mod) return;
  try {
    if (mod.show) mod.show(tray.title, tray.line, tray.speaking, tray.micOn, tray.bannerUrl);
    else mod.start(tray.title, tray.speaking);
  } catch {
    /* Refused by the OS; the room still works while the app is open. */
  }
}

/** Listens to the tray's Mute / Unmute / Leave buttons. Returns the unsubscribe. */
export function onTrayAction(fn: (action: TrayAction) => void): () => void {
  const mod = native();
  if (!mod?.addListener) return () => {};
  try {
    const sub = mod.addListener("onAction", (e) => {
      if (e?.action === "mute" || e?.action === "unmute" || e?.action === "leave") fn(e.action);
    });
    return () => sub.remove();
  } catch {
    return () => {};
  }
}

/** The line under the room's title in the tray. */
export function trayLine(opts: { speaking: boolean; micOn: boolean; hostName: string | null }): string {
  const how = opts.speaking ? (opts.micOn ? "On stage · mic on" : "On stage · muted") : "Listening live";
  return opts.hostName && !opts.speaking ? `${how} · ${opts.hostName}` : how;
}

export function stopBackgroundAudio(): void {
  try {
    native()?.stop();
  } catch {
    /* Not running. */
  }
}
