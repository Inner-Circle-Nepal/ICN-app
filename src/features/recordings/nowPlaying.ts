import { useSyncExternalStore } from "react";
import type { AudioPlayer, AudioStatus } from "expo-audio";

import { audioModule } from "@/lib/audio/module";

import { recordingArtwork } from "./artwork";

/**
 * The one recording playing in the app, Spotify-style (the user, 2026-12-21).
 *
 * Kept outside React, like the Chautari room's connection is kept outside
 * its screen: playback carries on when its screen is left (the mini bar,
 * `RecordingMiniBar`, shows it everywhere else), when the reader switches
 * apps, and when the phone locks. The system's media player (Android's
 * notification shade, iOS's lock screen and Control Center) shows it with
 * play/pause and 15-second skips.
 *
 * Audio mode: while a recording is loaded the app asks for the audio to
 * itself (`doNotMix`, which the system player needs) and to keep playing in
 * the background; when it stops, the defaults come back
 * (`mixWithOthers`, no background), which is what the Chautari room's clap
 * sound and LiveKit expect. A recording never plays during a Chautari room:
 * screens refuse to start one, and a room starting stops it
 * (`stopRecordingPlayback`, from the mini bar), because on iOS the two share
 * one audio session that LiveKit runs, and on Android LiveKit ignores losing
 * audio focus, so both would play at once.
 *
 * expo-audio is reached through `src/lib/audio/module.ts`, so a build
 * without it reports "unavailable" instead of crashing.
 */

export interface NowPlayingItem {
  /** The recording's id: the same recording is never loaded twice. */
  id: string;
  title: string;
  /** "Hosted by …", "Your recording". */
  subtitle: string | null;
  /** A saved file (`file://`) or the 6-hour signed link. */
  url: string;
  durationMs: number | null;
  /** The screen the mini bar opens. */
  route: string;
  bannerUrl?: string | null;
}

export type NowPlayingPhase = "loading" | "ready" | "failed";

export interface NowPlayingState {
  item: NowPlayingItem | null;
  phase: NowPlayingPhase;
  playing: boolean;
  buffering: boolean;
  /** Seconds. */
  position: number;
  /** Seconds; 0 until the file says. */
  duration: number;
}

const IDLE: NowPlayingState = {
  item: null,
  phase: "loading",
  playing: false,
  buffering: false,
  position: 0,
  duration: 0,
};

/** A file that hasn't loaded in this long is reported as failed. */
const LOAD_TIMEOUT_MS = 20_000;
const SKIP_SECONDS = 15;
const ALBUM = "Chautari · Inner Circle Nepal";

let state: NowPlayingState = IDLE;
let player: AudioPlayer | null = null;
let detach: (() => void) | null = null;
const listeners = new Set<() => void>();

function emit(next: Partial<NowPlayingState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

/** Whether this build can play recordings at all. */
export function canPlayRecordings(): boolean {
  return audioModule() !== null;
}

function setMode(active: boolean) {
  const mod = audioModule();
  if (!mod) return;
  void mod
    .setAudioModeAsync(
      active
        ? { playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: "doNotMix" }
        : { shouldPlayInBackground: false, interruptionMode: "mixWithOthers" },
    )
    .catch(() => {});
}

function fromStatus(s: AudioStatus): Partial<NowPlayingState> {
  return {
    phase: s.isLoaded ? "ready" : state.phase,
    playing: s.playing,
    buffering: s.isBuffering,
    position: s.currentTime,
    duration: s.duration > 0 ? s.duration : state.duration,
  };
}

/** Stops and forgets the recording; the system player goes too. */
export function stopRecordingPlayback() {
  const p = player;
  player = null;
  detach?.();
  detach = null;
  if (p) {
    try {
      p.pause();
      p.clearLockScreenControls();
    } catch {
      /* already gone */
    }
    try {
      p.remove();
    } catch {
      /* already gone */
    }
    setMode(false);
  }
  if (state.item) emit(IDLE);
}

/**
 * Plays a recording: resumes it if it is the one loaded, otherwise replaces
 * whatever was playing.
 */
export function playRecording(item: NowPlayingItem) {
  if (player && state.item?.id === item.id) {
    if (state.phase === "failed") {
      stopRecordingPlayback();
    } else {
      try {
        player.play();
      } catch {
        /* the button stays as it was */
      }
      return;
    }
  }
  stopRecordingPlayback();

  const mod = audioModule();
  if (!mod) return;
  let p: AudioPlayer;
  try {
    p = mod.createAudioPlayer(item.url, { updateInterval: 250 });
  } catch {
    emit({ ...IDLE, item, phase: "failed" });
    return;
  }
  player = p;
  setMode(true);
  emit({ ...IDLE, item, duration: (item.durationMs ?? 0) / 1000 });

  const sub = p.addListener("playbackStatusUpdate", (s) => {
    if (player !== p) return;
    emit(fromStatus(s));
    // Played to the end: back to the start, ready to play again.
    if (s.didJustFinish) {
      p.pause();
      void p.seekTo(0).catch(() => {});
    }
  });
  // A file that loads before the listener is attached sends no update.
  const poll = setInterval(() => {
    if (player !== p || !p.isLoaded) return;
    clearInterval(poll);
    emit(fromStatus(p.currentStatus));
  }, 500);
  const timer = setTimeout(() => {
    if (player === p && !p.isLoaded) emit({ phase: "failed", playing: false });
  }, LOAD_TIMEOUT_MS);
  detach = () => {
    clearInterval(poll);
    clearTimeout(timer);
    sub.remove();
  };

  try {
    p.play();
  } catch {
    /* shows as paused */
  }

  // The system player: the logo or banner arrives a moment later.
  const metadata = { title: item.title, artist: item.subtitle ?? undefined, albumTitle: ALBUM };
  try {
    p.setActiveForLockScreen(true, metadata, {
      showSeekForward: true,
      showSeekBackward: true,
      seekForwardIntervalSeconds: SKIP_SECONDS,
      seekBackwardIntervalSeconds: SKIP_SECONDS,
    });
  } catch {
    /* plays without the system player */
  }
  void recordingArtwork(item.bannerUrl).then((artworkUrl) => {
    if (player !== p || !artworkUrl) return;
    try {
      p.updateLockScreenMetadata({ ...metadata, artworkUrl });
    } catch {
      /* keeps the words without a picture */
    }
  });
}

export function pauseRecording() {
  try {
    player?.pause();
  } catch {
    /* nothing playing */
  }
}

export function toggleRecording() {
  if (!player || state.phase !== "ready") return;
  if (state.playing) pauseRecording();
  else if (state.item) playRecording(state.item);
}

export function seekRecording(seconds: number) {
  if (!player || state.phase !== "ready") return;
  const to = Math.max(0, state.duration > 0 ? Math.min(seconds, state.duration) : seconds);
  void player.seekTo(to).catch(() => {});
  emit({ position: to });
}

export function skipRecording(deltaSeconds: number) {
  seekRecording(state.position + deltaSeconds);
}

/** The phone's copy of `id` was removed: if that file is playing, stop. */
export function stopIfPlayingFile(id: string) {
  if (state.item?.id === id && state.item.url.startsWith("file:")) stopRecordingPlayback();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useNowPlaying(): NowPlayingState {
  return useSyncExternalStore(subscribe, () => state);
}

/** For tests. */
export function nowPlayingSnapshot(): NowPlayingState {
  return state;
}
