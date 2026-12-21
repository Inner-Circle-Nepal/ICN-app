import { useCallback, useEffect, useMemo, useState } from "react";
import { Platform } from "react-native";
import type { AudioPlayer, AudioStatus } from "expo-audio";

import { audioModule } from "@/lib/audio/module";

/**
 * Plays one recording from its signed link (expo-audio, through the guarded
 * `src/lib/audio/module.ts`, so an old build without the module shows
 * "unavailable" instead of crashing).
 *
 * The player is made from the first link it is given and kept for the life of
 * the screen: a refetch brings a freshly signed link for the same file, and
 * swapping to it would restart the audio from the top.
 *
 * Not while a Chautari room is up (the screen checks): on iOS the two share
 * one audio session, which LiveKit runs, and on Android LiveKit ignores the
 * loss of audio focus, so both would play at once.
 */

export type PlayerPhase = "waiting" | "loading" | "ready" | "failed" | "unavailable";

export interface RecordingPlayer {
  phase: PlayerPhase;
  playing: boolean;
  buffering: boolean;
  /** Seconds. */
  position: number;
  /** Seconds; 0 until the file says. */
  duration: number;
  toggle: () => void;
  seek: (seconds: number) => void;
}

/** A file that hasn't loaded in this long is reported as failed. */
const LOAD_TIMEOUT_MS = 20_000;

export function useRecordingPlayer(url: string | null): RecordingPlayer {
  // The first link wins (see above). Adjusting state while rendering is
  // React's pattern for "remember the first value seen".
  const [source, setSource] = useState<string | null>(null);
  if (source === null && url) setSource(url);

  const player = useMemo<AudioPlayer | null>(() => {
    if (!source) return null;
    try {
      return audioModule()?.createAudioPlayer(source, { updateInterval: 250 }) ?? null;
    } catch {
      return null;
    }
  }, [source]);

  const [status, setStatus] = useState<AudioStatus | null>(null);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (!player) return;
    const sub = player.addListener("playbackStatusUpdate", (s) => {
      setStatus(s);
      // Played to the end: back to the start, ready to play again.
      if (s.didJustFinish) {
        player.pause();
        void player.seekTo(0);
      }
    });
    // A file that loads before the listener is attached sends no update.
    const poll = setInterval(() => {
      if (!player.isLoaded) return;
      clearInterval(poll);
      setStatus(player.currentStatus);
    }, 500);
    const timer = setTimeout(() => {
      if (!player.isLoaded) setTimedOut(true);
    }, LOAD_TIMEOUT_MS);
    return () => {
      clearInterval(poll);
      clearTimeout(timer);
      sub.remove();
      try {
        player.remove();
      } catch {
        /* already gone */
      }
    };
  }, [player]);

  const loaded = status?.isLoaded ?? false;
  const phase: PlayerPhase = !source
    ? "waiting"
    : !player
      ? "unavailable"
      : loaded
        ? "ready"
        : timedOut
          ? "failed"
          : "loading";

  const toggle = useCallback(() => {
    if (!player || !loaded) return;
    try {
      if (player.playing) {
        player.pause();
        return;
      }
      if (Platform.OS === "ios") {
        // Play through the silent switch, as any listening app does.
        void audioModule()?.setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
      }
      player.play();
    } catch {
      /* the button stays as it was */
    }
  }, [player, loaded]);

  const seek = useCallback(
    (seconds: number) => {
      if (!player || !loaded) return;
      void player.seekTo(Math.max(0, seconds)).catch(() => {});
    },
    [player, loaded],
  );

  return {
    phase,
    playing: status?.playing ?? false,
    buffering: status?.isBuffering ?? false,
    position: status?.currentTime ?? 0,
    duration: status?.duration ?? 0,
    toggle,
    seek,
  };
}
