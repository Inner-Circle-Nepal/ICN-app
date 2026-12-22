import { useCallback, useEffect, useRef, useState } from "react";
import { audioSession } from "@/lib/livekit/platform";
import {
  ConnectionState,
  DisconnectReason,
  MediaDeviceFailure,
  Room,
  RoomEvent,
  type Participant,
  type RemoteParticipant,
} from "livekit-client";
import {
  ChautariError,
  requestJoin,
  setHandRaised,
  setRecordingConsent,
  type GetToken,
  type RoomRole,
} from "@/lib/api/chautari";
import { onNetworkChange } from "@/lib/network/module";
import { CHAT_TOPIC, decodeChatPacket, type ChatPacket } from "./chat";
import { EFFECT_TOPIC, decodeEffectPacket, type EffectPacket } from "./effects";
import { GIFT_TOPIC, decodeGiftPacket, type GiftPacket } from "./gifts";
import { joinContextHeaders } from "./joinContext";
import { ROOM_TOPIC, decodeRoomEvent, type RoomEventPacket } from "./roomEvents";
import { recordingQuestion, type RecordingQuestion } from "./recordingQuestion";
import { REACTION_TOPIC, decodeReactionsPacket, type ReactionItem } from "./reactions";

/**
 * Being in a live room.
 *
 * Drives `livekit-client`'s `Room` directly rather than using
 * `@livekit/components-react`: that library exists to provide prefab UI, and
 * this app has its own design system down to the hairline. Owning the Room
 * instance also means owning reconnection and teardown, which is where the
 * failures a listener actually notices live.
 *
 * The app never decides what it may do. It asks the server for a token, and
 * the token says. `canPublish` below is read back from the grant, not chosen
 * here — a bug in this file cannot hand someone a microphone.
 */

export type RoomPhase =
  | "idle"
  | "requesting"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "left"
  | "ended"
  | "error";

/**
 * Why a connection finished, when LiveKit tells us.
 *
 * These used to be one `"ended"` phase carrying the text "The host closed the
 * room, or the connection was lost for too long" — honest, but it made three
 * very different events indistinguishable to the reader. Being removed by a
 * host and losing signal in a tunnel deserve different sentences.
 */
export type EndReason =
  | "host_ended"
  /** Closed by the server: no host or moderator in it for 5 minutes. */
  | "unattended"
  | "removed"
  | "connection_lost"
  | "joined_elsewhere"
  | "unknown";

export interface RoomMember {
  identity: string;
  name: string;
  isSpeaking: boolean;
  isMuted: boolean;
  canPublish: boolean;
  isLocal: boolean;
  /**
   * Their picture, when the server put one in the token.
   *
   * Null for a reader who has set no photograph, and null for everyone when
   * the backend predates this field — the avatar falls back to initials in
   * both cases, which is what it drew before.
   */
  avatarUrl: string | null;
  /** Their public @handle, when they have a profile. Opens `/user/<username>`. */
  username: string | null;
  /** The room's host, as the server marked them in the token. */
  isHost: boolean;
  /** Holds the host's controls; can change mid-room, so read from attributes. */
  isModerator: boolean;
  /** A hand the server has put up for them; cleared when the host answers. */
  handRaised: boolean;
}

/** Identity of the room itself, as the SERVER reported it with the grant. */
export interface RoomIdentity {
  slug: string;
  title: string;
  status: "scheduled" | "live" | "ended";
  /** You have agreed to be recorded in this room (asked once per room). */
  recordingConsent?: boolean;
}

export interface ChautariRoomState {
  phase: RoomPhase;
  error: string | null;
  /**
   * Why the join failed, while `phase` is "error": the server's refusal
   * `reason` (`room_full`, `removed_from_room`, …), or `offline` / `timeout`
   * / `connection` when the network was the problem.
   */
  errorReason: string | null;
  endReason: EndReason | null;
  /**
   * The room the server actually let us into. Null until the grant arrives.
   * Display only — never consulted for permission.
   */
  identity: RoomIdentity | null;
  /** What the server granted. Authoritative; never set from the UI. */
  role: RoomRole | null;
  canPublish: boolean;
  micEnabled: boolean;
  /** Why the microphone could not be turned on, in words a reader can act on. */
  micError: string | null;
  /** True only for a denied OS permission, which Settings can fix. */
  micBlocked: boolean;
  dismissMicError: () => void;
  members: RoomMember[];
  listenerCount: number;
  connect: () => void;
  leave: () => void;
  toggleMic: () => void;
  retry: () => void;
  /** Stop hearing these identities. The screen owns persistence. */
  setBlocked: (identities: ReadonlySet<string>) => void;
  /**
   * Live chat packets the server pushes into the room (see features/chautari/
   * chat.ts). Returns the unsubscribe function. The chat hook owns the list.
   */
  onChatPacket: (listener: (packet: ChatPacket) => void) => () => void;
  /** Sound effects the server pushes into the room (applause). */
  onEffectPacket: (listener: (packet: EffectPacket) => void) => () => void;
  /** Gifts to the host, as the server announces them. */
  onGiftPacket: (listener: (packet: GiftPacket) => void) => () => void;
  /** Room events: the lock changed, someone is asking to join (roomEvents.ts). */
  onRoomEvent: (listener: (packet: RoomEventPacket) => void) => () => void;
  /** Batches of emoji reactions (reactions.ts). */
  onReactions: (listener: (items: ReactionItem[]) => void) => () => void;
  /** Being recorded now: from the join, then the server's room events. */
  recording: boolean;
  /** This app just started or stopped it; the event says the same to others. */
  noteRecording: (on: boolean) => void;
  /** The server has stored this reader's yes to being recorded. */
  noteRecordingConsent: () => void;
  /** The question to show now, if any (recordingQuestion.ts). */
  recordingQuestion: RecordingQuestion | null;
  /** Rejects when the server couldn't be told; the question then stands. */
  answerRecordingQuestion: (consent: boolean) => Promise<void>;
  /** Closed without an answer: the mic stays off, and tapping it asks again. */
  putOffRecordingQuestion: () => void;
}

/**
 * Stop receiving audio from blocked participants, and resume it on unblock.
 *
 * Unsubscribing rather than turning the volume down: nothing from a blocked
 * person is downloaded or decoded, and it works the same on every platform.
 * Called from every member sync, so a track published after the block, or by
 * someone who rejoined, is caught as soon as the room reports it.
 */
function applyBlocks(room: Room, blocked: ReadonlySet<string>): void {
  for (const p of room.remoteParticipants.values()) {
    const wanted = !blocked.has(p.identity);
    for (const pub of p.audioTrackPublications.values()) {
      /* Only touch a publication whose subscription is actually wrong. */
      const isDesired = pub.isDesired !== false;
      if (isDesired !== wanted) pub.setSubscribed(wanted);
    }
  }
}

/**
 * The public profile a participant is carrying: avatar, username, host flag.
 *
 * `metadata` is a free-form string that LiveKit relays verbatim, so every
 * assumption about it has to be checked here: it can be absent, it can be a
 * leftover shape from an older server, and on a self-hosted deployment it can
 * be something another tool wrote. A parse failure is not worth a log line or
 * a thrown error — it means this person is drawn from their initials, exactly
 * as they were before the field existed.
 *
 * Only `http(s)` is accepted. The URL goes straight into an `<Image source>`,
 * and `data:` or `file:` arriving from a room full of strangers is not
 * something to hand to the image loader.
 */
function profileFromMetadata(metadata?: string): {
  avatarUrl: string | null;
  username: string | null;
  isHost: boolean;
} {
  const none = { avatarUrl: null, username: null, isHost: false };
  if (!metadata) return none;
  try {
    const parsed: unknown = JSON.parse(metadata);
    if (typeof parsed !== "object" || parsed === null) return none;
    const { avatar, username, host } = parsed as {
      avatar?: unknown;
      username?: unknown;
      host?: unknown;
    };
    const trimmed = typeof avatar === "string" ? avatar.trim() : "";
    return {
      avatarUrl: /^https?:\/\//i.test(trimmed) ? trimmed : null,
      // Same shape the server enforces; anything else is not a handle.
      username:
        typeof username === "string" && /^[a-z0-9_]{3,30}$/.test(username) ? username : null,
      isHost: host === true,
    };
  } catch {
    return none;
  }
}

function toMember(p: Participant, isLocal: boolean): RoomMember {
  const micTrack = [...p.audioTrackPublications.values()][0];
  return {
    identity: p.identity,
    // `p.identity` is the Clerk user id. Rendering it would expose a string
    // like `user_asodifhoq2ijf` — the pre-PR-5 behavior that made the
    // display-name bug visible in the first place. "Guest" is reserved for
    // participants whose server-side display_name resolution also failed;
    // see site/src/lib/chautari/displayName.ts.
    name: p.name?.trim() || "Guest",
    isSpeaking: p.isSpeaking,
    // No publication at all reads as muted: nothing is being heard either way.
    isMuted: micTrack ? micTrack.isMuted : true,
    canPublish: Boolean(p.permissions?.canPublish),
    isLocal,
    ...profileFromMetadata(p.metadata),
    handRaised: Boolean(p.attributes?.hand),
    isModerator: Boolean(p.attributes?.mod),
  };
}

/** Field-by-field equality, so an unchanged participant keeps its object. */
function sameMember(a: RoomMember, b: RoomMember): boolean {
  return (
    a.identity === b.identity &&
    a.name === b.name &&
    a.isSpeaking === b.isSpeaking &&
    a.isMuted === b.isMuted &&
    a.canPublish === b.canPublish &&
    a.isLocal === b.isLocal &&
    a.avatarUrl === b.avatarUrl &&
    a.username === b.username &&
    a.isHost === b.isHost &&
    a.handRaised === b.handRaised &&
    a.isModerator === b.isModerator
  );
}

function endReasonFrom(reason?: DisconnectReason): EndReason {
  switch (reason) {
    case DisconnectReason.ROOM_DELETED:
    case DisconnectReason.ROOM_CLOSED:
      return "host_ended";
    case DisconnectReason.PARTICIPANT_REMOVED:
      return "removed";
    /*
     * `DUPLICATE_IDENTITY` (= 2 in @livekit/protocol 1.52.1): "another
     * participant with the same identity has joined the room". The LiveKit
     * identity is the canonical user id, so this is the same reader opening
     * the room on a second device — the older session is the one dropped.
     *
     * It used to fall through to "unknown" and tell them the conversation
     * had ended. It had not; it is still running, on their other handset.
     */
    case DisconnectReason.DUPLICATE_IDENTITY:
      return "joined_elsewhere";
    case DisconnectReason.SIGNAL_CLOSE:
    case DisconnectReason.STATE_MISMATCH:
    case DisconnectReason.SERVER_SHUTDOWN:
      return "connection_lost";
    /*
     * No reason at all is LiveKit giving up on its own reconnect attempts
     * (livekit-client 2.23: "could not recover connection after 10 attempts",
     * about 45 s of retrying), seen with the phone offline. Every ending the
     * server decides arrives with a reason, so this one never means the room
     * closed. It used to read "This conversation has ended" with no way back
     * while the room was still live. If the room did end meanwhile, Try
     * again's join request says so (`room_ended`).
     */
    case undefined:
      return "connection_lost";
    default:
      return "unknown";
  }
}

function micFailureMessage(error: unknown): { message: string; blocked: boolean } {
  switch (MediaDeviceFailure.getFailure(error)) {
    case MediaDeviceFailure.PermissionDenied:
      return {
        message:
          "Inner Circle Nepal does not have permission to use your microphone. " +
          "Allow it in Settings to speak.",
        blocked: true,
      };
    case MediaDeviceFailure.NotFound:
      return { message: "No microphone was found on this device.", blocked: false };
    case MediaDeviceFailure.DeviceInUse:
      return {
        message: "Your microphone is being used by another app. Close it and try again.",
        blocked: false,
      };
    default:
      return { message: "Your microphone could not be turned on.", blocked: false };
  }
}

/**
 * How long a reader who lost their connection is kept "reconnecting" before
 * the app stops and shows Connection lost with Try again. Counted from the
 * first sign of trouble, whoever noticed it (LiveKit or the phone's network).
 *
 * LiveKit's own retrying can't be the clock: it gave up after ~45 s with the
 * phone offline, but kept going for minutes when its message channel came
 * back and the audio couldn't. Readers in a tunnel or a lift deserve longer
 * than 45 s; after 5 minutes they have probably put the phone down, and
 * joining them back in would be a surprise.
 */
export const REJOIN_WINDOW_MS = 5 * 60_000;

/**
 * Pauses between the app's own rejoin attempts while the phone seems online;
 * the last one repeats. The first attempt is immediate, and one is made at
 * once whenever the phone's network comes back.
 *
 * Backing off, not a fixed 5 s: every attempt asks the site for a join token,
 * and the site allows 60 per reader per 10 minutes (`chautari-token`). Every
 * 5 s for 5 minutes is ~60 on its own, and the reader would end on "Too many
 * join attempts". This schedule is at most ~17 in the window.
 */
export const REJOIN_DELAYS_MS = [2_000, 5_000, 10_000, 20_000] as const;

function rejoinDelay(failures: number): number {
  return REJOIN_DELAYS_MS[Math.min(failures, REJOIN_DELAYS_MS.length) - 1] ?? REJOIN_DELAYS_MS[0];
}

/**
 * A join that failed without the server deciding anything: no answer, a
 * timeout, a server error, or LiveKit's own connect failing. Worth trying
 * again. Refusals (`room_ended`, `removed_from_room`, ...) are answers, and
 * are shown as they are.
 */
function isTransientJoinFailure(e: unknown): boolean {
  if (!(e instanceof ChautariError)) return true;
  return e.reason === "offline" || e.reason === "timeout" || e.status >= 500;
}

export function useChautariRoom(
  slug: string,
  getToken: GetToken,
  displayName: string | null,
): ChautariRoomState {
  const [phase, setPhase] = useState<RoomPhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [errorReason, setErrorReason] = useState<string | null>(null);
  const [endReason, setEndReason] = useState<EndReason | null>(null);
  const [identity, setIdentity] = useState<RoomIdentity | null>(null);
  const [role, setRole] = useState<RoomRole | null>(null);
  const [canPublish, setCanPublish] = useState(false);
  const [micEnabled, setMicEnabled] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [micBlocked, setMicBlocked] = useState(false);
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [recording, setRecording] = useState(false);
  /** Their hand was up when the recording started, so they're asked too. */
  const [handAtStart, setHandAtStart] = useState(false);
  const [questionPutOff, setQuestionPutOff] = useState(false);
  /** `identity.recordingConsent`, readable from a LiveKit event. */
  const agreedRef = useRef(false);
  /** The question turned a live mic off: a yes turns it back on. */
  const micWasOn = useRef(false);

  const roomRef = useRef<Room | null>(null);

  /*
   * Guards against a late callback from a connection the user already left.
   * Incremented on every connect and teardown; a handler whose captured
   * generation is stale does nothing.
   */
  const generation = useRef(0);
  // The server said it is closing the room because nobody ran it; the
  // disconnect that follows is then not the host's doing.
  const closingUnattended = useRef(false);

  /*
   * The phase, readable synchronously.
   *
   * `connect` used to close over the `phase` STATE for its re-entry guard,
   * which put `phase` in its dependency list and gave the callback a new
   * identity on every transition. The screen's connect-effect depended on the
   * returned object, so it re-ran constantly; combined with `leave()` setting
   * the phase back to "idle", a deliberate leave immediately reconnected —
   * a fresh token request, a new Room and a participant upsert on every exit.
   *
   * Reading the phase from a ref keeps `connect` stable for the life of a
   * slug, so the effect can depend on it safely.
   */
  const phaseRef = useRef<RoomPhase>("idle");
  const setPhaseSafely = useCallback((next: RoomPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  /*
   * THE GUARD, in one sentence: leaving lands on "left", and only "idle"
   * invites an automatic connection.
   *
   * There is deliberately no second flag tracking "the user left". One was
   * tried and removed: it was written by `leave()` and `connect()` and read
   * by nothing, which is worse than useless — it looked like protection, so
   * the phase could have been "simplified" back to "idle" by someone who
   * believed the flag was doing the work.
   *
   * The phase is the single source of truth. Three rules keep it honest:
   *
   *   - `leave()` sets "left", never "idle".
   *   - the screen's auto-connect effect fires only on "idle".
   *   - `connect()` and `retry()` are the only ways back, and both are
   *     explicit user actions.
   *
   * `tests/chautariRoom.test.tsx` fails on all three if any is undone.
   */

  /*
   * Latest inputs without rebuilding the callbacks.
   *
   * `getToken` comes from Clerk's `useAuth()` and is not guaranteed stable
   * across renders; `displayName` changes when the profile loads. Neither
   * should change the identity of `connect`.
   */
  const getTokenRef = useRef(getToken);
  const displayNameRef = useRef(displayName);

  /** Previous members, so unchanged rows keep their object identity. */
  const membersRef = useRef<RoomMember[]>([]);

  /** Identities the reader has blocked; read on every sync. */
  const blockedRef = useRef<ReadonlySet<string>>(new Set());

  /* Whoever is showing the chat. A Set, so the panel and a preview can both listen. */
  const chatListeners = useRef(new Set<(packet: ChatPacket) => void>());
  const effectListeners = useRef(new Set<(packet: EffectPacket) => void>());
  const giftListeners = useRef(new Set<(packet: GiftPacket) => void>());
  const roomEventListeners = useRef(new Set<(packet: RoomEventPacket) => void>());
  const reactionListeners = useRef(new Set<(items: ReactionItem[]) => void>());

  /**
   * Rebuild the member list, reusing objects for anyone who did not change.
   *
   * `ActiveSpeakersChanged` fires continuously during a real conversation.
   * Allocating a fresh object per participant each time made every row a new
   * reference, so a memoised row could never skip a render and a 200-person
   * room re-rendered in full several times a second. Only the people whose
   * state actually changed get a new object now.
   */
  const syncMembers = useCallback((room: Room) => {
    applyBlocks(room, blockedRef.current);
    const next: RoomMember[] = [
      toMember(room.localParticipant, true),
      ...[...room.remoteParticipants.values()].map((p: RemoteParticipant) => toMember(p, false)),
    ];

    const prev = membersRef.current;
    const byIdentity = new Map(prev.map((m) => [m.identity, m]));

    let changed = next.length !== prev.length;
    const reconciled = next.map((m, i) => {
      const old = byIdentity.get(m.identity);
      if (old && sameMember(old, m)) {
        if (prev[i] !== old) changed = true; // same person, different position
        return old;
      }
      changed = true;
      return m;
    });

    if (!changed) return; // Nothing to tell React about.
    membersRef.current = reconciled;
    setMembers(reconciled);
  }, []);

  /*
   * The microphone.
   *
   * `micJob` is a change LiveKit is still working on, and what the reader last
   * asked for. Opening a mic takes a moment, and LiveKit reports it as off
   * until it has finished, so meanwhile the request is the truth; the rest of
   * the time LiveKit is, because a host can mute someone without them tapping
   * anything. The button, the mini bar and the tray must match what the next
   * tap does, or a tap meant to mute opens the mic.
   */
  const micJob = useRef<{ room: Room; on: boolean } | null>(null);

  const isMicOn = useCallback((room: Room): boolean => {
    const job = micJob.current;
    return job?.room === room ? job.on : room.localParticipant.isMicrophoneEnabled;
  }, []);

  /** Turn the mic on or off; the last request wins. Rejects if it can't be opened. */
  const setMic = useCallback(async (room: Room, on: boolean): Promise<void> => {
    setMicEnabled(on);
    if (micJob.current?.room === room) {
      // The change under way picks this up when it finishes.
      micJob.current.on = on;
      return;
    }
    const job = { room, on };
    micJob.current = job;
    let target: boolean;
    let failure: unknown;
    do {
      target = job.on;
      failure = null;
      try {
        await room.localParticipant.setMicrophoneEnabled(target);
      } catch (e) {
        failure = e;
      }
      // Again only if the reader changed their mind, never because LiveKit
      // disagrees: that may be the host muting them.
    } while (job.on !== target);
    if (micJob.current === job) micJob.current = null;
    if (roomRef.current !== room) return;
    setMicEnabled(room.localParticipant.isMicrophoneEnabled);
    if (failure && target) throw failure;
  }, []);

  const teardown = useCallback(async () => {
    generation.current += 1;
    const room = roomRef.current;
    roomRef.current = null;
    if (room) {
      room.removeAllListeners();
      try {
        await room.disconnect();
      } catch {
        // Already gone.
      }
    }
    membersRef.current = [];
    await audioSession.stop();
  }, []);

  /*
   * Losing the connection and getting back in.
   *
   * `lostSince` is when trouble was first noticed; `deadline` fires
   * REJOIN_WINDOW_MS later and gives up if the reader is still
   * reconnecting. When LiveKit stops retrying first, the app rejoins by
   * itself (a fresh token and a new Room, as Try again would), every
   * REJOIN_DELAYS_MS (backing off) while the phone has a network, and at once when it gets
   * one back. Everything here is cleared on success, leave, retry and unmount.
   */
  const lostSince = useRef<number | null>(null);
  const deadline = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rejoinTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Failed rejoin attempts since the connection was lost; sets the next pause. */
  const rejoinFailures = useRef(0);
  /** The phone's last reported network; true until told otherwise. */
  const online = useRef(true);
  /** `join(true)`, reachable from timers without a circular dependency. */
  const rejoinRef = useRef<() => void>(() => {});

  const clearLost = useCallback(() => {
    lostSince.current = null;
    rejoinFailures.current = 0;
    if (deadline.current) clearTimeout(deadline.current);
    if (rejoinTimer.current) clearTimeout(rejoinTimer.current);
    deadline.current = null;
    rejoinTimer.current = null;
  }, []);

  const giveUp = useCallback(() => {
    clearLost();
    void teardown();
    setEndReason("connection_lost");
    setPhaseSafely("ended");
    membersRef.current = [];
    setMembers([]);
    setMicEnabled(false);
  }, [clearLost, teardown, setPhaseSafely]);

  const markLost = useCallback(() => {
    if (lostSince.current !== null) return;
    lostSince.current = Date.now();
    deadline.current = setTimeout(() => {
      deadline.current = null;
      if (phaseRef.current === "reconnecting") giveUp();
    }, REJOIN_WINDOW_MS);
  }, [giveUp]);

  const scheduleRejoin = useCallback((delayMs: number) => {
    if (rejoinTimer.current) clearTimeout(rejoinTimer.current);
    rejoinTimer.current = setTimeout(() => {
      rejoinTimer.current = null;
      if (phaseRef.current !== "reconnecting") return;
      // Offline: the network listener calls back the moment it returns.
      if (!online.current) return;
      rejoinRef.current();
    }, delayMs);
  }, []);

  /** LiveKit has given up on a connection the app still wants back. */
  const beginRejoin = useCallback(() => {
    markLost();
    setPhaseSafely("reconnecting");
    setMicEnabled(false);
    // Members stay on screen: the room is very likely still going.
    void teardown().then(() => scheduleRejoin(0));
  }, [markLost, teardown, scheduleRejoin, setPhaseSafely]);

  const join = useCallback((rejoin: boolean) => {
    const current = phaseRef.current;
    if (rejoin) {
      if (current !== "reconnecting") return;
    } else if (current === "connecting" || current === "connected" || current === "requesting") {
      return;
    }

    /*
     * Reachable from "idle", "left", "ended" and "error" — every one of them
     * a deliberate act by the reader, never an effect firing on its own.
     */
    const mine = ++generation.current;
    closingUnattended.current = false;
    if (!rejoin) {
      clearLost();
      setError(null);
      setEndReason(null);
      setPhaseSafely("requesting");
    }

    void (async () => {
      try {
        /*
         * The token is requested fresh every time, including on reconnect.
         * It lives ten minutes by design, so holding one for the length of a
         * broadcast would fail exactly when someone's train went into a
         * tunnel.
         */
        const grant = await requestJoin(
          getTokenRef.current,
          { roomSlug: slug, displayName: displayNameRef.current },
          await joinContextHeaders(),
        );
        if (mine !== generation.current) return;

        setRole(grant.role);
        setCanPublish(grant.canPublish);
        // The server's own name for this room. Display only.
        if (grant.room) setIdentity(grant.room);
        agreedRef.current = grant.room?.recordingConsent === true;
        micWasOn.current = false;
        setRecording(grant.room?.recording === true);
        setHandAtStart(false);
        setQuestionPutOff(false);
        if (!rejoin) setPhaseSafely("connecting");

        // Must precede connect: the OS audio route is configured here, and
        // on Android a missing session means no sound at all.
        await audioSession.start();
        if (mine !== generation.current) return;

        /*
         * Set once `room.connect` resolves. LiveKit also reports a connect
         * that fails as a disconnect (`JOIN_FAILURE`), during the attempt;
         * taken as an ending, it cleared the rejoin and showed "This
         * conversation has ended" while the room was live. A failed attempt
         * belongs to the catch below, which knows whether to retry.
         */
        let established = false;
        const room = new Room({
          // Audio only — there is no video anywhere in this product.
          adaptiveStream: false,
          dynacast: false,
        });
        roomRef.current = room;

        room
          .on(RoomEvent.DataReceived, (payload, _participant, _kind, topic) => {
            // Only the server sends data into a room: chat, sound effects, gifts.
            if (mine !== generation.current) return;
            if (topic === CHAT_TOPIC) {
              const packet = decodeChatPacket(payload);
              if (packet) chatListeners.current.forEach((listener) => listener(packet));
            } else if (topic === EFFECT_TOPIC) {
              const packet = decodeEffectPacket(payload);
              if (packet) effectListeners.current.forEach((listener) => listener(packet));
            } else if (topic === GIFT_TOPIC) {
              const packet = decodeGiftPacket(payload);
              if (packet) giftListeners.current.forEach((listener) => listener(packet));
            } else if (topic === ROOM_TOPIC) {
              const packet = decodeRoomEvent(payload);
              if (packet?.type === "closing") closingUnattended.current = true;
              if (packet?.type === "recording") {
                const me = room.localParticipant;
                const mustAnswer = packet.active && grant.role !== "host" && !agreedRef.current;
                const onStage = Boolean(me.permissions?.canPublish);
                setRecording(packet.active);
                setQuestionPutOff(false);
                setHandAtStart(mustAnswer && !onStage && Boolean(me.attributes?.hand));
                // Off until they answer. The server mutes them too.
                micWasOn.current = mustAnswer && onStage && isMicOn(room);
                if (micWasOn.current) void setMic(room, false).catch(() => undefined);
              }
              if (packet) roomEventListeners.current.forEach((listener) => listener(packet));
            } else if (topic === REACTION_TOPIC) {
              const items = decodeReactionsPacket(payload);
              if (items.length) reactionListeners.current.forEach((listener) => listener(items));
            }
          })
          .on(RoomEvent.ParticipantConnected, () => syncMembers(room))
          .on(RoomEvent.ParticipantDisconnected, () => syncMembers(room))
          .on(RoomEvent.TrackPublished, () => syncMembers(room))
          .on(RoomEvent.TrackUnpublished, () => syncMembers(room))
          /* Also how a host's mute reaches the person it mutes. */
          .on(RoomEvent.TrackMuted, () => {
            setMicEnabled(isMicOn(room));
            syncMembers(room);
          })
          .on(RoomEvent.TrackUnmuted, () => {
            setMicEnabled(isMicOn(room));
            syncMembers(room);
          })
          .on(RoomEvent.ActiveSpeakersChanged, () => syncMembers(room))
          /* A picture set or cleared mid-room, relayed by LiveKit. */
          .on(RoomEvent.ParticipantMetadataChanged, () => syncMembers(room))
          .on(RoomEvent.ParticipantAttributesChanged, () => syncMembers(room))
          .on(RoomEvent.LocalTrackPublished, () => {
            setMicEnabled(isMicOn(room));
            syncMembers(room);
          })
          .on(RoomEvent.LocalTrackUnpublished, () => {
            setMicEnabled(isMicOn(room));
            syncMembers(room);
          })
          /*
           * A host can revoke a speaker mid-room. The permissions change
           * arrives here, and the mic button must disappear immediately
           * rather than at the next reconnect.
           */
          .on(RoomEvent.ParticipantPermissionsChanged, () => {
            const onStage = Boolean(room.localParticipant.permissions?.canPublish);
            setCanPublish(onStage);
            // Off the stage: a mic still opening must not stay open.
            if (!onStage && micJob.current?.room === room) micJob.current.on = false;
            setMicEnabled(isMicOn(room));
            syncMembers(room);
          })
          /*
           * LiveKit reconnects in two ways and names them differently: a quick
           * resume that only redials the server (`SignalReconnecting`) and a
           * full rejoin (`Reconnecting`). Listening only to the second left a
           * reader with dead audio and a LIVE label for the whole time a
           * resume was being retried, up to LiveKit giving up (~45 s). Both
           * end in `Reconnected` or `Disconnected`.
           */
          .on(RoomEvent.SignalReconnecting, () => {
            if (mine !== generation.current) return;
            markLost();
            setPhaseSafely("reconnecting");
          })
          .on(RoomEvent.Reconnecting, () => {
            if (mine !== generation.current) return;
            markLost();
            setPhaseSafely("reconnecting");
          })
          .on(RoomEvent.Reconnected, () => {
            if (mine !== generation.current) return;
            clearLost();
            setPhaseSafely("connected");
            syncMembers(room);
          })
          .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
            if (mine !== generation.current) return;
            /*
             * CLIENT_INITIATED is our own `leave()` or teardown completing.
             * It is not an ending worth a screen — the user already knows.
             */
            if (reason === DisconnectReason.CLIENT_INITIATED) return;
            if (!established) return;
            const ended = endReasonFrom(reason);
            /* Not an ending: keep trying, up to REJOIN_WINDOW_MS. */
            if (ended === "connection_lost") {
              beginRejoin();
              return;
            }
            clearLost();
            setEndReason(ended === "host_ended" && closingUnattended.current ? "unattended" : ended);
            setPhaseSafely("ended");
            membersRef.current = [];
            setMembers([]);
            setMicEnabled(false);
          });

        await room.connect(grant.url, grant.token);
        established = true;
        if (mine !== generation.current) {
          await room.disconnect();
          return;
        }

        clearLost();
        setPhaseSafely("connected");
        setCanPublish(Boolean(room.localParticipant.permissions?.canPublish) || grant.canPublish);
        syncMembers(room);
      } catch (e) {
        if (mine !== generation.current) return;
        if (rejoin && isTransientJoinFailure(e)) {
          void teardown();
          rejoinFailures.current += 1;
          scheduleRejoin(rejoinDelay(rejoinFailures.current));
          return;
        }
        clearLost();
        const message =
          e instanceof ChautariError
            ? e.message
            : "Could not connect to this room. Please try again.";
        setError(message);
        setErrorReason(e instanceof ChautariError ? e.reason : "connection");
        setPhaseSafely("error");
        void teardown();
      }
    })();
  }, [
    slug,
    syncMembers,
    teardown,
    setPhaseSafely,
    clearLost,
    markLost,
    beginRejoin,
    scheduleRejoin,
    isMicOn,
    setMic,
  ]);

  const connect = useCallback(() => join(false), [join]);

  /** Explicit connect, used by `retry` without making `connect` self-referential. */
  const connectRef = useRef(connect);

  /*
   * The three "latest value" refs are synced after render, not during it.
   *
   * Writing a ref in the render body is what `react-hooks/refs` forbids, and
   * for a real reason: a render that React throws away would still have
   * mutated it. Every reader of these runs later — inside a callback, an
   * effect or a LiveKit event — so updating them here is both legal and
   * early enough.
   */
  useEffect(() => {
    getTokenRef.current = getToken;
    displayNameRef.current = displayName;
    connectRef.current = connect;
    rejoinRef.current = () => join(true);
  });

  const leave = useCallback(() => {
    clearLost();
    void teardown();
    /* "left", not "idle" — see the guard note above `phaseRef`. */
    setPhaseSafely("left");
    setMembers([]);
    setMicEnabled(false);
    setMicError(null);
    setMicBlocked(false);
    setRole(null);
    setCanPublish(false);
    setRecording(false);
  }, [teardown, setPhaseSafely, clearLost]);

  const question = recordingQuestion({
    connected: phase === "connected",
    recording,
    agreed: identity?.recordingConsent === true,
    isHost: role === "host",
    onStage: canPublish,
    waitingToSpeak: handAtStart && members.some((m) => m.isLocal && m.handRaised),
  });

  const toggleMic = useCallback(() => {
    const room = roomRef.current;
    if (!room || !canPublish) return;

    const next = !isMicOn(room);
    if (next && question === "stage") {
      // No live mic in a recording before they've answered: ask again.
      setQuestionPutOff(false);
      return;
    }
    setMicError(null);
    setMicBlocked(false);
    void setMic(room, next).catch((e: unknown) => {
      /*
       * Reverting silently was the old behaviour, and it is the reason this
       * exists: a reader who had denied the microphone permission tapped the
       * button, watched it flip back, and had nothing to act on. The button
       * must never imply a live microphone it does not have.
       */
      const { message, blocked } = micFailureMessage(e);
      setMicError(message);
      setMicBlocked(blocked);
    });
  }, [canPublish, question, isMicOn, setMic]);

  const dismissMicError = useCallback(() => {
    setMicError(null);
    setMicBlocked(false);
  }, []);

  const retry = useCallback(() => {
    clearLost();
    void teardown().then(() => {
      setError(null);
      setEndReason(null);
      setPhaseSafely("idle");
      connectRef.current();
    });
  }, [teardown, setPhaseSafely, clearLost]);

  /* Never leave a connection, or a microphone, running past the screen. */
  useEffect(
    () => () => {
      clearLost();
      void teardown();
    },
    [teardown, clearLost],
  );

  /*
   * The phone's own network, so a reader who drops off Wi-Fi sees
   * RECONNECTING at once instead of after LiveKit's ~15 s check-in timeout
   * (fixed in LiveKit's server, not configurable). Display and timing only:
   * LiveKit still does the reconnecting. Builds without `expo-network` report
   * nothing and keep LiveKit's timing.
   */
  useEffect(
    () =>
      onNetworkChange((isOnline) => {
        online.current = isOnline;
        const current = phaseRef.current;
        if (!isOnline) {
          if (current === "connected") {
            markLost();
            setPhaseSafely("reconnecting");
          }
          return;
        }
        if (current !== "reconnecting") return;
        const room = roomRef.current;
        if (room?.state === ConnectionState.Connected) {
          // Back before LiveKit noticed anything.
          clearLost();
          setPhaseSafely("connected");
          syncMembers(room);
        } else if (!room) {
          // Between the app's own attempts: try now rather than wait.
          scheduleRejoin(0);
        }
        // Otherwise LiveKit is mid-reconnect; let it finish.
      }),
    [markLost, clearLost, scheduleRejoin, syncMembers, setPhaseSafely],
  );

  const onChatPacket = useCallback((listener: (packet: ChatPacket) => void) => {
    const listeners = chatListeners.current;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const onEffectPacket = useCallback((listener: (packet: EffectPacket) => void) => {
    const listeners = effectListeners.current;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const onGiftPacket = useCallback((listener: (packet: GiftPacket) => void) => {
    const listeners = giftListeners.current;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const onRoomEvent = useCallback((listener: (packet: RoomEventPacket) => void) => {
    const listeners = roomEventListeners.current;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const onReactions = useCallback((listener: (items: ReactionItem[]) => void) => {
    const listeners = reactionListeners.current;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const setBlocked = useCallback((identities: ReadonlySet<string>) => {
    blockedRef.current = identities;
    if (roomRef.current) applyBlocks(roomRef.current, identities);
  }, []);

  const noteRecordingConsent = useCallback(() => {
    agreedRef.current = true;
    setIdentity((prev) => (prev ? { ...prev, recordingConsent: true } : prev));
  }, []);

  const putOffRecordingQuestion = useCallback(() => setQuestionPutOff(true), []);

  const answerRecordingQuestion = useCallback(
    async (consent: boolean) => {
      if (question === "hand" && !consent) {
        await setHandRaised(getTokenRef.current, { roomSlug: slug, raised: false });
        setHandAtStart(false);
        return;
      }
      const mine = generation.current;
      await setRecordingConsent(getTokenRef.current, slug, consent);
      // Left, or rejoined with a fresh grant, while the answer was on its way.
      if (mine !== generation.current) return;
      if (consent) {
        noteRecordingConsent();
        setHandAtStart(false);
        const room = roomRef.current;
        if (room && micWasOn.current) {
          micWasOn.current = false;
          await setMic(room, true).catch(() => undefined);
        }
        return;
      }
      // The server moved them to listening; LiveKit's event says so as well.
      micWasOn.current = false;
      setCanPublish(false);
      setMicEnabled(false);
      setRole("listener");
    },
    [question, slug, noteRecordingConsent, setMic],
  );

  return {
    phase,
    error,
    errorReason,
    endReason,
    identity,
    role,
    canPublish,
    micEnabled,
    micError,
    micBlocked,
    dismissMicError,
    members,
    /*
     * Only the participants THIS client has been told about. On a large room
     * that is not the same number the server would report, which is why the
     * screen labels it "in the room" rather than quoting it as the audience.
     */
    listenerCount: members.filter((m) => !m.canPublish).length,
    connect,
    leave,
    toggleMic,
    retry,
    setBlocked,
    onChatPacket,
    onEffectPacket,
    onGiftPacket,
    onRoomEvent,
    onReactions,
    recording,
    noteRecording: setRecording,
    noteRecordingConsent,
    recordingQuestion: questionPutOff ? null : question,
    answerRecordingQuestion,
    putOffRecordingQuestion,
  };
}

/** True when the connection is in a state the reader should see a spinner for. */
export function isBusy(phase: RoomPhase): boolean {
  return phase === "requesting" || phase === "connecting" || phase === "reconnecting";
}

/** What to tell the reader when a room finishes without them asking. */
export const END_MESSAGES: Record<EndReason, { title: string; message: string }> = {
  host_ended: {
    title: "This conversation has ended",
    message: "The host closed the room.",
  },
  unattended: {
    title: "This conversation has ended",
    message: "The host and moderators had all left, so the room closed after 5 minutes.",
  },
  removed: {
    title: "You were removed from this room",
    message: "A host removed you from this conversation.",
  },
  connection_lost: {
    title: "Connection lost",
    message: "We could not keep you connected to this room. Check your signal and try again.",
  },
  joined_elsewhere: {
    title: "You joined from another device",
    message:
      "This conversation is still running — you opened it somewhere else, and a room can only " +
      "hold one of you. Carry on there, or rejoin here to move the conversation to this device.",
  },
  unknown: {
    title: "This conversation has ended",
    message: "The room closed, or the connection was lost for too long.",
  },
};

export { ConnectionState };
