import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The app's one recording player (`nowPlaying.ts`): one recording at a
 * time, the system player (tray / lock screen) with ICN artwork, and the
 * audio mode put back when it stops, so Chautari rooms get theirs.
 */

const h = vi.hoisted(() => {
  const players: FakePlayer[] = [];
  const modes: unknown[] = [];
  class FakePlayer {
    source: string;
    playing = false;
    isLoaded = false;
    removed = false;
    lockScreen: { active: boolean; metadata?: Record<string, unknown>; options?: Record<string, unknown> } = {
      active: false,
    };
    listeners: ((s: unknown) => void)[] = [];
    seeks: number[] = [];
    constructor(source: string) {
      this.source = source;
    }
    get currentStatus() {
      return { isLoaded: this.isLoaded, playing: this.playing, isBuffering: false, currentTime: 0, duration: 60 };
    }
    addListener(_e: string, fn: (s: unknown) => void) {
      this.listeners.push(fn);
      return { remove: () => (this.listeners = this.listeners.filter((l) => l !== fn)) };
    }
    play() {
      this.playing = true;
    }
    pause() {
      this.playing = false;
    }
    async seekTo(s: number) {
      this.seeks.push(s);
    }
    remove() {
      this.removed = true;
    }
    setActiveForLockScreen(active: boolean, metadata?: Record<string, unknown>, options?: Record<string, unknown>) {
      this.lockScreen = { active, metadata, options };
    }
    updateLockScreenMetadata(metadata: Record<string, unknown>) {
      this.lockScreen = { ...this.lockScreen, metadata };
    }
    clearLockScreenControls() {
      this.lockScreen = { active: false };
    }
    emit(s: Record<string, unknown>) {
      this.listeners.forEach((l) => l({ isLoaded: true, playing: this.playing, isBuffering: false, currentTime: 0, duration: 60, ...s }));
    }
  }
  return { players, modes, FakePlayer };
});

vi.mock("@/lib/audio/module", () => ({
  audioModule: () => ({
    createAudioPlayer: (source: string) => {
      const p = new h.FakePlayer(source);
      h.players.push(p);
      return p;
    },
    setAudioModeAsync: async (mode: unknown) => void h.modes.push(mode),
  }),
}));

vi.mock("@/features/recordings/artwork", () => ({
  recordingArtwork: async (banner: string | null | undefined) =>
    banner ? "file:///cache/artwork/banner.img" : "file:///cache/ExponentAsset-logo.png",
}));

const item = (over: Record<string, unknown> = {}) => ({
  id: "rec-1",
  title: "Budget talk",
  subtitle: "Hosted by Hari",
  url: "https://storage.test/a.ogg?sig=1",
  durationMs: 60_000,
  route: "/recording/tok1",
  ...over,
});

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("the recording player", () => {
  beforeEach(() => {
    vi.resetModules();
    h.players.length = 0;
    h.modes.length = 0;
  });
  const load = () => import("@/features/recordings/nowPlaying");

  it("plays in the background with the system player, ICN logo as the picture", async () => {
    const np = await load();
    np.playRecording(item());
    const p = h.players[0];
    expect(p.playing).toBe(true);
    expect(h.modes.at(-1)).toEqual({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: "doNotMix" });
    expect(p.lockScreen.active).toBe(true);
    expect(p.lockScreen.metadata).toMatchObject({
      title: "Budget talk",
      artist: "Hosted by Hari",
      albumTitle: "Chautari · Inner Circle Nepal",
    });
    expect(p.lockScreen.options).toMatchObject({ showSeekForward: true, showSeekBackward: true, seekForwardIntervalSeconds: 15 });
    await flush();
    expect(p.lockScreen.metadata?.artworkUrl).toBe("file:///cache/ExponentAsset-logo.png");
    expect(np.nowPlayingSnapshot().item?.id).toBe("rec-1");
  });

  it("uses the room's banner when there is one", async () => {
    const np = await load();
    np.playRecording(item({ bannerUrl: "https://media.test/banner.jpg" }));
    await flush();
    expect(h.players[0].lockScreen.metadata?.artworkUrl).toBe("file:///cache/artwork/banner.img");
  });

  it("the same recording resumes; another replaces it", async () => {
    const np = await load();
    np.playRecording(item());
    h.players[0].emit({});
    np.pauseRecording();
    np.playRecording(item({ url: "file:///docs/recordings/rec-1.ogg" }));
    expect(h.players).toHaveLength(1);
    expect(h.players[0].playing).toBe(true);

    np.playRecording(item({ id: "rec-2", title: "Other" }));
    expect(h.players).toHaveLength(2);
    expect(h.players[0].removed).toBe(true);
    expect(h.players[0].lockScreen.active).toBe(false);
    expect(np.nowPlayingSnapshot().item?.id).toBe("rec-2");
  });

  it("stopping clears the system player and gives the audio mode back", async () => {
    const np = await load();
    np.playRecording(item());
    np.stopRecordingPlayback();
    expect(h.players[0].removed).toBe(true);
    expect(h.players[0].lockScreen.active).toBe(false);
    expect(h.modes.at(-1)).toEqual({ shouldPlayInBackground: false, interruptionMode: "mixWithOthers" });
    expect(np.nowPlayingSnapshot().item).toBeNull();
  });

  it("follows the player's status, and goes back to the start at the end", async () => {
    const np = await load();
    np.playRecording(item());
    const p = h.players[0];
    p.emit({ currentTime: 12, duration: 59.5 });
    expect(np.nowPlayingSnapshot()).toMatchObject({ phase: "ready", position: 12, duration: 59.5, playing: true });
    p.emit({ didJustFinish: true, currentTime: 59.5 });
    expect(p.playing).toBe(false);
    expect(p.seeks).toContain(0);
  });

  it("seeking stays inside the recording; skipping moves from where it is", async () => {
    const np = await load();
    np.playRecording(item());
    const p = h.players[0];
    p.emit({ currentTime: 50, duration: 60 });
    np.skipRecording(15);
    expect(p.seeks.at(-1)).toBe(60);
    np.seekRecording(-5);
    expect(p.seeks.at(-1)).toBe(0);
  });

  it("removing the saved file stops it only when that file is what plays", async () => {
    const np = await load();
    np.playRecording(item());
    np.stopIfPlayingFile("rec-1"); // streaming: carries on
    expect(np.nowPlayingSnapshot().item?.id).toBe("rec-1");
    np.playRecording(item({ id: "rec-2", url: "file:///docs/recordings/rec-2.ogg" }));
    np.stopIfPlayingFile("rec-2");
    expect(np.nowPlayingSnapshot().item).toBeNull();
  });
});
