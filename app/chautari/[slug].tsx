import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  FlatList,
  Linking,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Reanimated, {
  interpolateColor,
  LayoutAnimationConfig,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { allowScreenSleep, keepScreenOn } from "@/lib/keepAwake/module";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth, useUser } from "@clerk/expo";
import Svg, { Path } from "react-native-svg";

import {
  ChautariError,
  endRoom,
  getRoomDetails,
  moderate,
  playRoomEffect,
  setHandRaised,
  startRoom,
  setRecording,
  setRecordingConsent,
  updateRoomSettings,
  type ModerationAction,
  type RoomDetails,
  type RoomSettings,
} from "@/lib/api/chautari";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { WaitingRoom } from "@/components/chautari/WaitingRoom";
import {
  END_MESSAGES,
  isBusy,
  type ChautariRoomState,
  type RoomMember,
} from "@/features/chautari/useChautariRoom";
import { useActiveRoom } from "@/features/chautari/ActiveRoom";
import { usePushNudge } from "@/features/pushNudge/context";
import { ReaderApiError, sendReport } from "@/lib/api/readerProfile";
import type { ReportReasonId, ReportTarget } from "@/features/reports/reasons";
import {
  blockPerson,
  getBlockedIdentities,
  onBlockedPeopleChange,
  unblockPerson,
} from "@/lib/storage/chautariBlocks";
import { isClerkConfigured } from "@/constants/config";
import { isLiveKitAvailable } from "@/lib/livekit/platform";
import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing, type ThemePalette } from "@/theme/tokens";
import { ListenerTile, SpeakerTile } from "@/components/chautari/RoomTiles";
import { RoomControls } from "@/components/chautari/RoomControls";
import { InviteSheet } from "@/components/chautari/InviteSheet";
import { AskToJoin } from "@/components/chautari/AskToJoin";
import { JoinRequestsSheet, JoinRequestsStrip } from "@/components/chautari/JoinRequests";
import { BellIcon, InfoIcon, LockIcon, RecordIcon } from "@/components/chautari/RoomIcons";
import {
  RoomHelpOverlay,
  useHelpTargets,
  type HelpItem,
  type HelpTargets,
} from "@/components/chautari/RoomHelp";
import { useJoinRequests } from "@/features/chautari/useJoinRequests";
import { PersonSheet } from "@/components/chautari/PersonSheet";
import { HandsSheet } from "@/components/chautari/HandsSheet";
import { LeaveSheet } from "@/components/chautari/LeaveSheet";
import { GiftSheet } from "@/components/chautari/GiftSheet";
import { GiftBurst } from "@/components/chautari/GiftBurst";
import { SupportersSheet } from "@/components/chautari/SupportersSheet";
import { SupportersStrip } from "@/components/chautari/SupportersStrip";
import { useRoomSupporters } from "@/features/chautari/useRoomSupporters";
import { useRoomGifts } from "@/features/chautari/useRoomGifts";
import { useWallet } from "@/features/wallet/useWallet";
import { ChatSheet, ChatStrip } from "@/components/chautari/RoomChat";
import { useRoomChat } from "@/features/chautari/useRoomChat";
import { handAlertsOn, onHandAlertsChange, setChatInView } from "@/features/chautari/roomAlerts";
import { saveHandAlerts } from "@/features/chautari/handAlertsSetting";
import { allowRoomAlerts } from "@/lib/notifications/local";
import { useRoomEffects } from "@/features/chautari/useRoomEffects";
import { useRoomReactions } from "@/features/chautari/useRoomReactions";
import { ReactionLayer } from "@/components/chautari/ReactionLayer";
import { useMyProfile } from "@/features/profile/useMyProfile";
import { ConfirmSheet, type ConfirmRequest } from "@/components/ConfirmSheet";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { useToast } from "@/components/Toast";
import { ErrorMessage } from "@/components/ErrorMessage";

/**
 * Inside a Chautari room — Direction B ("The dispatch").
 *
 * The screen reads like a live broadcast chyron over the top, with the
 * substance below:
 *
 *   ┌ ← ALL ROOMS                                       SHARE ┐
 *   │ LIVE · on air 24:16 · 51 in the room                     │  (chyron)
 *   │                                                          │
 *   │ Who pays for the new federal budget?                     │  (headline)
 *   │ Hosted by Rina Shrestha      YOU · HOST                  │
 *   │                                                          │
 *   │ ON STAGE · 4                                             │
 *   │ ⟨RS⟩  ⟨BK⟩  ⟨SG⟩  ⟨PT⟩                                    │
 *   │                                                          │
 *   │ NOW SPEAKING  Bikash Karki                               │  (red bar)
 *   │                                                          │
 *   │ READERS IN THE ROOM · 44                                 │
 *   │ ⟨…⟩ ⟨…⟩ ⟨…⟩ ⟨…⟩ ⟨…⟩                                       │  (grid)
 *   └──────────────────────────────────────────────────────────┘
 *   [ END ROOM ]                 [ ⌛ LIVE · TAP TO MUTE ]
 *
 * The screen never decides what the reader may do: `role` and `canPublish`
 * come back from the server with the join token, and the microphone button
 * only exists when the token says so. A host revoking a speaker mid-room
 * arrives as a permissions event and the button disappears.
 *
 * Deferred (requires server changes — see docs):
 *   - desk tag ("ECONOMICS DESK") in the chyron
 *   - "RE:" article tie-in in the headline area
 *   - HANDS UP · N section (no API to surface raised hands to the host)
 *   - FROM THE NEWSROOM · N section (no is-staff flag on participants)
 *   - affiliation line on NOW SPEAKING ("— finance secretary, Karnali")
 */

interface ListenerRow {
  key: string;
  member: RoomMember;
}

const LISTENER_COLUMNS = 4;
/** Makes the back arrow a full-size target. */
const BACK_HIT_SLOP = { top: 4, bottom: 4, left: 16, right: 12 };
/** Our hold on the screen (keep-awake locks are per tag). */
const KEEP_AWAKE_TAG = "chautari-room";

/** What the screen shows before the shared room exists: a join about to start. */
const noop = () => {};
const IDLE_ROOM: ChautariRoomState = {
  phase: "idle",
  error: null,
  errorReason: null,
  endReason: null,
  identity: null,
  role: null,
  canPublish: false,
  micEnabled: false,
  micError: null,
  micBlocked: false,
  dismissMicError: noop,
  members: [],
  listenerCount: 0,
  connect: noop,
  leave: noop,
  toggleMic: noop,
  retry: noop,
  setBlocked: noop,
  onChatPacket: () => noop,
  onEffectPacket: () => noop,
  onGiftPacket: () => noop,
  onRoomEvent: () => noop,
  onReactions: () => noop,
  recording: false,
  noteRecording: noop,
  noteRecordingConsent: noop,
  recordingQuestion: null,
  answerRecordingQuestion: async () => {},
  putOffRecordingQuestion: noop,
};

function isRoomNotFound(e: unknown): boolean {
  return e instanceof ChautariError && e.reason === "room_not_found";
}

/**
 * Join refusals from `POST /token` (see CLAUDE.md, Chautari: Joining). The
 * server's message is the description; `retry` is whether trying again could
 * work. Reasons not listed here are treated as connection problems.
 */
const JOIN_REFUSALS: Record<string, { kicker: string; title: string; retry: boolean }> = {
  room_not_found: { kicker: "Room not found", title: "This room doesn't exist", retry: false },
  room_ended: { kicker: "Room closed", title: "This conversation has ended", retry: false },
  room_not_started: { kicker: "Not live yet", title: "This room hasn't started", retry: true },
  room_full: { kicker: "Room full", title: "This room is full", retry: true },
  removed_from_room: { kicker: "Chautari", title: "You can't rejoin this room", retry: false },
  not_signed_in: { kicker: "Chautari", title: "Sign in to join", retry: true },
  account_suspended: { kicker: "Account suspended", title: "You can't join rooms", retry: false },
};

/**
 * Outer guard: isolate Clerk hooks under <ClerkProvider>.
 *
 * `_layout.tsx` only mounts <ClerkProvider> when `isClerkConfigured`. If this
 * screen called `useAuth` / `useUser` directly, an unconfigured build would
 * crash the moment the room screen mounts. The outer function renders a
 * static fallback with no hooks for that case; the actual room UI lives in
 * `ChautariRoomScreenActive`, which is mounted only when it is safe.
 */
export default function ChautariRoomScreen() {
  if (!isClerkConfigured) {
    return <ChautariUnavailable />;
  }
  return <ChautariRoomScreenActive />;
}

function ChautariUnavailable() {
  const router = useRouter();
  const back = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/chautari");
  };
  return (
    <Shell onBack={back} onShare={null} title="Chautari">
      <EmptyState
        kicker="Chautari"
        title="Conversations are unavailable"
        description="This build has no account system configured."
      />
    </Shell>
  );
}

function ChautariRoomScreenActive() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    slug?: string | string[];
    title?: string;
    host?: string;
    live?: string;
  }>();
  const raw = Array.isArray(params.slug) ? params.slug[0] : params.slug;
  const slug = raw ? decodeURIComponent(raw) : "";
  const hintedTitle = typeof params.title === "string" ? params.title : null;
  const hintedHost = typeof params.host === "string" && params.host ? params.host : null;
  // Set by the room list for a room it showed as live (see readyToJoin).
  const hintedLive = params.live === "1";

  const { recordChautariOpen } = usePushNudge();
  useEffect(() => {
    if (slug) recordChautariOpen();
  }, [slug, recordChautariOpen]);

  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const { isLoaded: authLoaded, isSignedIn, getToken, userId } = useAuth();
  const { user } = useUser();

  const { profile, isError: profileError, refetch: refetchProfile } = useMyProfile();
  const displayName = profile?.display_name ?? null;
  const localImageUrl = profile?.avatar_url ?? (user?.hasImage ? user.imageUrl : null);

  /*
   * The connection lives in ActiveRoomProvider, not here, so going Back keeps
   * the reader in the room (see MiniRoomBar). This screen only asks to enter
   * and reads the shared state; before that state exists it shows an idle
   * room, which renders the same "Checking your access" as a fresh join.
   */
  const { active, enter, leave: leaveRoom, room: sharedRoom } = useActiveRoom();
  const room: ChautariRoomState =
    active?.slug === slug && sharedRoom ? sharedRoom : IDLE_ROOM;

  /*
   * The hand follows the server: once the room carries it as an attribute,
   * it survives a reconnect and comes down by itself when the host answers.
   * A tap shows at once through `handLocal`, which holds the tapped value
   * until the room's attribute moves away from what it was at the tap (the
   * server's change arriving), then the attribute takes over again. `sticky`
   * covers a server that could not tell the room: the tapped value stays.
   */
  const [handLocal, setHandLocal] = useState<{
    value: boolean;
    attrAtTap: boolean;
    sticky: boolean;
  } | null>(null);
  const handInFlight = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const toast = useToast();

  const isHost = room.role === "host";
  /*
   * A moderator is appointed live, as a room attribute, so the reader's own
   * member entry is the source; the join grant only knows about it after a
   * reconnect. Display only: the server checks every action itself.
   */
  const localMember = room.members.find((m) => m.isLocal);
  const isModerator = !isHost && (localMember?.isModerator ?? room.role === "moderator");
  const canModerate = isHost || isModerator;
  const myRole = isHost ? "host" : isModerator ? "moderator" : room.canPublish ? "speaker" : "listener";
  const handAttr = localMember?.handRaised ?? false;
  const handRaised =
    handLocal && (handLocal.sticky || handAttr === handLocal.attrAtTap)
      ? handLocal.value
      : handAttr;
  const title = room.identity?.title ?? hintedTitle ?? "Chautari";

  const getTokenRef = useRef(getToken);
  useEffect(() => {
    getTokenRef.current = getToken;
  });

  const [liveAudioSupported] = useState(isLiveKitAvailable);

  /*
   * The room's public details: banner, host, moderators, and whether it is
   * live yet. A booked room shows its waiting room and is polled until
   * someone starts it, at which point the screen joins by itself.
   */
  const queryClient = useQueryClient();
  const alreadyHere = active?.slug === slug;
  const details = useQuery({
    // Per account: `canStart` (Go live, Invite, the lock) is about who asks,
    // and another account on this phone must never see the last one's answer.
    queryKey: ["chautari-room", slug, isSignedIn ? (userId ?? null) : null],
    queryFn: () => getRoomDetails(slug, isSignedIn ? getToken : undefined),
    // Once Clerk knows who this is, or the details are fetched twice (signed
    // out, then signed in) and Go live can be missing for a moment.
    enabled: Boolean(slug) && authLoaded,
    // A missing room is an answer, not a failure: no point asking again.
    retry: (count, e) => count < 1 && !isRoomNotFound(e),
    refetchInterval: (q) => (q.state.data?.room.status === "scheduled" ? 20_000 : false),
  });
  const roomDetails = details.data?.room ?? null;
  // In the room, the connection knows best: it hears every change, also while
  // this screen is closed. Before that, the room's details.
  const recording = room.identity ? room.recording : roomDetails?.recording === true;
  // The list passes the host's name along; a room opened any other way (just
  // created, a link, a notification) gets it from the room's details.
  const hostName = hintedHost ?? roomDetails?.host.name ?? null;
  /*
   * A room opened from the list as live joins straight away, and the token
   * route can answer that it hasn't started (it was only booked, or the
   * booking lapsed, which the token route also calls "not started"). Then
   * the details decide, as for any other room: the waiting room, or "did
   * not go ahead".
   */
  const notStarted = room.phase === "error" && room.errorReason === "room_not_started";
  const missing = !alreadyHere && isRoomNotFound(details.error);
  const waiting = (!alreadyHere || notStarted) && roomDetails?.status === "scheduled";
  const lapsed = (!alreadyHere || notStarted) && roomDetails?.status === "ended";
  // Do not join until we know the room is live, unless the list just showed
  // it live: then the details load alongside, for the banner, host and
  // moderators. An older server without the details endpoint errors here,
  // and the join goes ahead as before.
  // The server names a participant from their profile once, at join. Joining
  // before the profile exists (a new reader still on the sign-up form)
  // would show them as "Guest" for the whole session.
  const readyToJoin =
    alreadyHere ||
    ((hintedLive || !details.isLoading) && !missing && !waiting && !lapsed && profile !== null);

  useEffect(() => {
    if (!liveAudioSupported || !isSignedIn || !slug || !readyToJoin) return;
    enter({ slug, hintedTitle, hintedHost });
  }, [liveAudioSupported, isSignedIn, slug, hintedTitle, hintedHost, enter, readyToJoin]);

  // "Not started": the details may predate that answer, so ask again.
  const refetchDetails = details.refetch;
  useEffect(() => {
    if (notStarted) void refetchDetails();
  }, [notStarted, refetchDetails]);
  // The waiting room it fell back to goes live: join, as a fresh room would.
  const roomStatus = roomDetails?.status;
  const lastStatus = useRef(roomStatus);
  const retryJoin = room.retry;
  useEffect(() => {
    const was = lastStatus.current;
    lastStatus.current = roomStatus;
    if (notStarted && was === "scheduled" && roomStatus === "live") retryJoin();
  }, [notStarted, roomStatus, retryJoin]);

  const [starting, setStarting] = useState(false);
  /** Why Go live or Cancel failed in the waiting room; shown on that screen. */
  const [waitingError, setWaitingError] = useState<string | null>(null);
  /** The question on screen before removing someone, starting early or cancelling. */
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const refreshRoom = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["chautari-room", slug] });
    void queryClient.invalidateQueries({ queryKey: ["chautari-rooms"] });
  }, [queryClient, slug]);

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/chautari");
  }, [router]);

  /* Leave or End room: drop the connection, then go back. */
  const leaveAndBack = useCallback(() => {
    leaveRoom();
    goBack();
  }, [leaveRoom, goBack]);

  /*
   * Back keeps a live room running. A room that ended, failed or was left
   * has nothing to keep, so Back clears it rather than leaving it behind the
   * mini bar.
   */
  const live = room.phase !== "ended" && room.phase !== "error" && room.phase !== "left";
  const back = live ? goBack : leaveAndBack;

  const share = useCallback(async () => {
    try {
      const url = `https://icn.news/chautari/${encodeURIComponent(slug)}`;
      await Share.share({
        message: `Join "${title}" on Chautari: ${url}`,
        url,
        title,
      });
    } catch {
      /* Share sheet dismissed — not an error. */
    }
  }, [slug, title]);

  const { noteRecordingConsent } = room;
  const sendHand = useCallback(
    async (next: boolean, agreed: boolean): Promise<"done" | "consent_required"> => {
      // One request at a time; the button already shows the tapped value.
      if (handInFlight.current) return "done";
      handInFlight.current = true;
      const previous = handLocal;
      setHandLocal({ value: next, attrAtTap: handAttr, sticky: false });
      try {
        const { visible } = await setHandRaised(getTokenRef.current, {
          roomSlug: slug,
          raised: next,
          displayName,
          ...(agreed ? { recordingConsent: true as const } : {}),
        });
        if (agreed) noteRecordingConsent();
        // Not visible to the room: keep the tapped value, as before.
        if (!visible) setHandLocal({ value: next, attrAtTap: handAttr, sticky: true });
        // The button itself shows it (red, pulsing); no message to read.
        setNotice(null);
      } catch (e) {
        setHandLocal(previous);
        if (e instanceof ChautariError && e.reason === "recording_consent_required") {
          return "consent_required";
        }
        setNotice(e instanceof ChautariError ? e.message : "Could not do that.");
      } finally {
        handInFlight.current = false;
      }
      return "done";
    },
    [handLocal, handAttr, slug, displayName, noteRecordingConsent],
  );

  /*
   * Going on stage in a room being recorded means being in the recording, so
   * raising a hand there asks first, once per room. The server has the last
   * word: if it knows of a recording this screen hasn't heard about yet, its
   * refusal opens the same question.
   */
  const agreedToRecording = room.identity?.recordingConsent === true;
  const toggleHand = useCallback(async () => {
    const next = !handRaised;
    const ask = () =>
      setConfirm({
        title: "Speak in the recording?",
        message:
          "This room is being recorded. If you're brought on stage, your voice will be in the recording, and the host can share it.",
        cancelLabel: "Not now",
        confirmLabel: "I agree",
        onConfirm: () => sendHand(true, true),
      });
    if (next && recording && !agreedToRecording) return ask();
    if ((await sendHand(next, false)) === "consent_required") ask();
  }, [handRaised, recording, agreedToRecording, sendHand]);

  const act = useCallback(
    async (targetUserId: string, action: ModerationAction) => {
      try {
        const res = await moderate(getTokenRef.current, {
          roomSlug: slug,
          targetUserId,
          action,
        });
        if (!res.applied) {
          toast.show({
            icon: "info",
            message: "Saved, but the change may take a moment to reach the room.",
          });
        }
      } catch (e) {
        setNotice(e instanceof ChautariError ? e.message : "Could not do that.");
      }
    },
    [slug, toast],
  );

  const confirmAct = useCallback(
    (member: RoomMember, action: ModerationAction) => {
      if (action !== "remove") {
        void act(member.identity, action);
        return;
      }
      const ask = () =>
        setConfirm({
          title: `Remove ${member.name}?`,
          message: "They will be disconnected and cannot rejoin this room.",
          cancelLabel: "Keep them",
          confirmLabel: "Remove",
          destructive: true,
          onConfirm: () => act(member.identity, "remove"),
        });
      // The person sheet is closing as this runs; on iOS a sheet opened while
      // another is still sliding away is never shown.
      setTimeout(ask, Platform.OS === "ios" ? 350 : 0);
    },
    [act],
  );

  // The host's and moderators' way out (LeaveSheet): leave quietly, or end
  // the room for everyone once they confirm it there.
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const endForEveryone = useCallback(() => {
    setEnding(true);
    // Ending the room stops its recording; say it was kept, as Stop does.
    const wasRecording = recording;
    void endRoom(getTokenRef.current, slug)
      .then(() => {
        setLeaveOpen(false);
        leaveAndBack();
        if (wasRecording) toast.show({ icon: "check", message: "Recording stopped and saved." });
      })
      .catch((e: unknown) => {
        setLeaveOpen(false);
        setNotice(e instanceof ChautariError ? e.message : "Could not end the room.");
      })
      .finally(() => setEnding(false));
  }, [slug, leaveAndBack, recording, toast]);

  /*
   * Report and block — available to everyone in the room, not only the host.
   *
   * Blocking is local: the reader stops hearing that person, here and in any
   * later room, without anyone else being told. Reporting goes to the
   * newsroom through the same contact pipeline as the Settings form, with
   * the room and the person's identity attached so a moderator can act.
   */
  const [blocked, setBlockedState] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    void getBlockedIdentities().then(setBlockedState);
    // Unblocking from Settings' "Blocked people" reaches a room already open.
    return onBlockedPeopleChange((people) =>
      setBlockedState(new Set(people.map((p) => p.identity))),
    );
  }, []);
  // Read by `toggleBlock` (an event handler), synced after render.
  const blockedRef = useRef(blocked);
  useEffect(() => {
    blockedRef.current = blocked;
  }, [blocked]);
  const setRoomBlocked = room.setBlocked;
  useEffect(() => {
    setRoomBlocked(blocked);
  }, [blocked, setRoomBlocked]);

  /*
   * Takes a member from the stage or the author of a chat message alike.
   * The name and picture are stored with the block so Settings can list who
   * was blocked. The screen updates at once; storage then tells every
   * listener (this screen included) the settled list.
   */
  const toggleBlock = useCallback(
    (person: {
      identity: string;
      name?: string | null;
      username?: string | null;
      avatarUrl?: string | null;
    }) => {
      const wasBlocked = blockedRef.current.has(person.identity);
      setBlockedState((prev) => {
        const next = new Set(prev);
        if (wasBlocked) next.delete(person.identity);
        else next.add(person.identity);
        return next;
      });
      void (wasBlocked ? unblockPerson(person.identity) : blockPerson(person));
    },
    [],
  );

  // Reports go to the newsroom's review queue; the server attaches the evidence.
  const report = useCallback((target: ReportTarget, reason: ReportReasonId, details: string) => {
    void sendReport(getTokenRef.current, target, reason, details)
      .then((message) => toast.show({ icon: "check", message }))
      .catch((e: unknown) =>
        setNotice(e instanceof ReaderApiError ? e.message : "Your report wasn't sent. Try again."),
      );
  }, [toast]);

  /*
   * Tap a person: their sheet. Host controls for the host; block and report
   * for everyone (App Store guideline 1.2: every user must be able to).
   *
   * Only the identity is held, so the sheet always shows the live member —
   * muted a moment ago, hand just raised — rather than a stale snapshot.
   */
  const [sheetIdentity, setSheetIdentity] = useState<string | null>(null);
  const openMember = useCallback((member: RoomMember) => {
    setSheetIdentity(member.identity);
  }, []);
  const sheetMember = sheetIdentity
    ? (room.members.find((m) => m.identity === sheetIdentity) ?? null)
    : null;

  const viewProfile = useCallback(
    (username: string) => {
      // The room keeps running behind the mini bar while the profile is open.
      router.push(`/user/${encodeURIComponent(username)}`);
    },
    [router],
  );

  const hands = useMemo(
    () => room.members.filter((m) => m.handRaised && !m.canPublish && !m.isLocal),
    [room.members],
  );
  const [handsOpen, setHandsOpen] = useState(false);

  /* Live chat: history on join, then whatever the server pushes into the room. */
  const chat = useRoomChat(slug, room, getToken, blocked);
  const [chatOpen, setChatOpen] = useState(false);
  const openChat = () => {
    chat.setOpen(true);
    setChatOpen(true);
    setChatInView(slug);
  };
  const closeChat = () => {
    chat.setOpen(false);
    setChatOpen(false);
    setChatInView(null);
  };
  // No mention toasts for a chat the reader is reading (`useRoomAlerts`).
  useEffect(() => () => setChatInView(null), []);
  const chatRole = isHost ? "host" : isModerator ? "moderator" : room.canPublish ? "speaker" : "listener";
  const canChat = Boolean(isSignedIn) && room.phase === "connected";

  // Keep the screen on while the reader is looking at a connected room: a
  // host who is talking shouldn't have the phone dim and lock under them.
  // Only while this screen is in front; the mini bar, other screens and the
  // background behave as usual.
  const connected = room.phase === "connected";
  useFocusEffect(
    useCallback(() => {
      if (!connected) return undefined;
      keepScreenOn(KEEP_AWAKE_TAG);
      return () => allowScreenSleep(KEEP_AWAKE_TAG);
    }, [connected]),
  );

  /*
   * Applause: the host or a moderator asks the server; every app, the
   * clapper's included, plays it when the server's packet arrives. No
   * spinner; one request at a time, and a refusal is shown.
   */
  const effectLine = useRoomEffects(room);
  const clapInFlight = useRef(false);
  const clap = async () => {
    if (clapInFlight.current) return;
    clapInFlight.current = true;
    try {
      await playRoomEffect(getToken, slug, "clap");
    } catch (e) {
      setNotice(e instanceof ChautariError ? e.message : "Could not do that.");
    } finally {
      clapInFlight.current = false;
    }
  };
  // Emoji reactions: anyone in the room; they float up from the bottom right.
  const reactions = useRoomReactions(slug, room);

  /* Gifts: anyone but the host, once the server has gifts switched on. */
  const wallet = useWallet();
  const shownGift = useRoomGifts(room);
  const supporters = useRoomSupporters(slug, room, wallet.data?.giftsEnabled === true);
  const [supportersOpen, setSupportersOpen] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const canGift = Boolean(isSignedIn) && !isHost && wallet.data?.giftsEnabled === true;

  // Invite people: the host or a moderator, booked or live. Nobody running
  // the room is offered, nor the reader themselves.
  const [inviteOpen, setInviteOpen] = useState(false);
  const inviteExclude = useMemo(
    () =>
      [
        profile?.username,
        roomDetails?.host.username,
        ...(roomDetails?.moderators.map((m) => m.username) ?? []),
      ].filter((u): u is string => Boolean(u)),
    [profile?.username, roomDetails],
  );

  /*
   * Invite only. The lock is the host's and moderators' (in a booked room,
   * whoever may start it); members may invite their own followers when the
   * room allows it. A change by anyone reaches every app as a room event.
   */
  const inviteOnly = roomDetails?.inviteOnly === true;
  const membersCanInvite = roomDetails?.membersCanInvite === true;
  const canChangeSettings = canModerate || details.data?.canStart === true;
  const canInvite = canModerate || (membersCanInvite && room.phase === "connected");
  const [settingsBusy, setSettingsBusy] = useState(false);
  const saveSettings = useCallback(
    async (changes: Partial<RoomSettings>) => {
      setSettingsBusy(true);
      try {
        const saved = await updateRoomSettings(getToken, slug, changes);
        queryClient.setQueriesData<{ room: RoomDetails; canStart: boolean }>(
          { queryKey: ["chautari-room", slug] },
          (d) => (d ? { ...d, room: { ...d.room, ...saved } } : d),
        );
        if (changes.inviteOnly !== undefined) {
          toast.show({
            icon: "check",
            message: saved.inviteOnly
              ? "Invite only: people now ask to join, and you let them in."
              : "Anyone can join this room now.",
          });
        }
      } catch (e) {
        toast.show({
          icon: "info",
          message: e instanceof ChautariError ? e.message : "Couldn't change that. Try again.",
        });
      } finally {
        setSettingsBusy(false);
      }
    },
    [getToken, slug, queryClient, toast],
  );
  /*
   * Recording. The host or a moderator starts and stops it from the top bar;
   * everyone sees REC in the status strip. The connection follows the
   * server's `recording` room event, which also arrives when the room closes
   * or the recorder fails; the cached details are kept in step for the next
   * time this screen opens.
   */
  const [recordingBusy, setRecordingBusy] = useState(false);
  const { noteRecording } = room;
  const showRecording = useCallback(
    (on: boolean) => {
      noteRecording(on);
      queryClient.setQueriesData<{ room: RoomDetails; canStart: boolean }>(
        { queryKey: ["chautari-room", slug] },
        (d) => (d ? { ...d, room: { ...d.room, recording: on } } : d),
      );
    },
    [noteRecording, queryClient, slug],
  );

  const { onRoomEvent } = room;
  useEffect(
    () =>
      onRoomEvent((event) => {
        if (event.type === "settings") void queryClient.invalidateQueries({ queryKey: ["chautari-room", slug] });
        if (event.type === "recording") showRecording(event.active);
      }),
    [onRoomEvent, queryClient, slug, showRecording],
  );

  const askToggleRecording = useCallback(() => {
    const starting = !recording;
    setConfirm({
      title: starting ? "Start recording?" : "Stop recording?",
      message: starting
        ? `Everyone in the room is told it's being recorded. People on stage who haven't agreed to be recorded are muted until they do. ${
            isHost ? "You'll find the recording in Your recordings." : "Only the host gets the recording."
          }`
        : `The recording stops and is saved${isHost ? " to Your recordings" : " for the host"}.`,
      cancelLabel: starting ? "Not now" : "Keep recording",
      confirmLabel: starting ? "Start recording" : "Stop recording",
      onConfirm: async () => {
        setRecordingBusy(true);
        // A moderator who presses Record has agreed by doing so. Noted before
        // the room event can arrive, or it would ask them.
        const agrees = starting && !isHost;
        if (agrees) noteRecordingConsent();
        try {
          const res = await setRecording(getToken, slug, starting ? "start" : "stop");
          showRecording(res.recording);
          if (agrees) void setRecordingConsent(getToken, slug, true).catch(() => undefined);
          toast.show({
            icon: "check",
            message: res.recording ? "Recording started." : "Recording stopped and saved.",
          });
        } catch (e) {
          // Already in the state asked for (someone else pressed it): show that.
          if (e instanceof ChautariError && e.reason === "already_recording") showRecording(true);
          if (e instanceof ChautariError && e.reason === "not_recording") showRecording(false);
          toast.show({
            icon: "info",
            message: e instanceof ChautariError ? e.message : "Couldn't change the recording. Try again.",
          });
        } finally {
          setRecordingBusy(false);
        }
      },
    });
  }, [recording, isHost, getToken, slug, showRecording, noteRecordingConsent, toast]);
  const record =
    canModerate && room.phase === "connected"
      ? { recording, busy: recordingBusy, onToggle: askToggleRecording }
      : null;

  /*
   * The bell: raised-hand notifications while the app is in the background,
   * for the host and moderators who want them (off by default, the user:
   * hosts won't want all the sounds). Remembered on the phone for every room
   * the reader runs. Turning it on is when the phone asks for notifications,
   * if it hasn't. Read by `useRoomAlerts`.
   */
  const handBell = useSyncExternalStore(onHandAlertsChange, handAlertsOn, handAlertsOn);
  const toggleHandBell = useCallback(async () => {
    if (handAlertsOn()) {
      saveHandAlerts(false);
      toast.show({ icon: "bell", message: "Raised-hand notifications off, in all your rooms." });
      return;
    }
    if (!(await allowRoomAlerts())) {
      toast.show({ icon: "info", message: "Notifications are off for this app. Turn them on in your phone's Settings." });
      return;
    }
    saveHandAlerts(true);
    toast.show({ icon: "bell", message: "You'll be notified when a hand goes up while you're away, in all your rooms." });
  }, [toast]);
  const bell =
    canModerate && room.phase === "connected"
      ? { on: handBell, onToggle: () => void toggleHandBell() }
      : null;
  const lock = canChangeSettings
    ? {
        locked: inviteOnly,
        busy: settingsBusy,
        onToggle: () => void saveSettings({ inviteOnly: !inviteOnly }),
      }
    : { locked: inviteOnly, busy: false };
  const joinRequests = useJoinRequests(slug, room, canModerate);
  const [requestsOpen, setRequestsOpen] = useState(false);

  // Nobody else running the room: the site closes it 5 minutes after the
  // last host or moderator leaves (the site's chautari-unattended job).
  /*
   * The ⓘ overlay: what every button in the room does, for whoever is
   * looking. Each item is labelled only if its control is on screen.
   */
  const helpTargets = useHelpTargets();
  const [helpOpen, setHelpOpen] = useState(false);
  const closeHelp = useCallback(() => setHelpOpen(false), []);
  const helpItems = useMemo(
    (): HelpItem[] => [
      { id: "back", title: "Back", text: "See all rooms. You keep listening." },
      {
        id: "record",
        title: "Record",
        text: isHost
          ? "Start or stop recording. It's saved to Your recordings."
          : "Start or stop recording. It goes to the host.",
      },
      {
        id: "bell",
        title: "Hand alerts",
        text: "Get a notification when someone raises a hand while you're out of the app. Stays as you set it for your next rooms.",
      },
      {
        id: "lock",
        title: "Invite only",
        text: canModerate
          ? "Lock the room: only people you invite or let in can join."
          : "Only invited people can join this room.",
      },
      { id: "share", title: "Share", text: "Send someone a link to this room." },
      canModerate
        ? { id: "leave", title: "Leave or end", text: "Leave quietly, or end the room for everyone." }
        : { id: "leave", title: "Leave", text: "Leave the room." },
      { id: "hands", title: "Raised hands", text: "People asking to speak. Bring them on stage." },
      { id: "clap", title: "Applause", text: "Play a clap for everyone in the room." },
      { id: "react", title: "React", text: "Send an emoji everyone sees." },
      { id: "gift", title: "Gift", text: "Send the host a gift." },
      { id: "mic", title: "Microphone", text: "Mute or unmute. Filled in means the room hears you." },
      { id: "hand", title: "Raise hand", text: "Ask to speak. The host can bring you on stage." },
    ],
    [isHost, canModerate],
  );

  const lastInCharge = !room.members.some((m) => !m.isLocal && (m.isHost || m.isModerator));

  const speakers = useMemo(
    () =>
      room.members
        .filter((m) => m.canPublish)
        // Host first, then moderators, then everyone else on stage.
        .sort(
          (a, b) =>
            Number(b.isHost) * 2 + Number(b.isModerator) -
            (Number(a.isHost) * 2 + Number(a.isModerator)),
        ),
    [room.members],
  );
  const listenerRows = useMemo<ListenerRow[]>(
    () =>
      room.members
        .filter((m) => !m.canPublish)
        .map((m) => ({ key: m.identity, member: m })),
    [room.members],
  );

  // Hooks must come before any early returns — the ticker runs for every
  // phase, we just do not render its result until connected.
  const ticker = useOnAirTicker();

  /* ------------------------------------------------------------ gating */

  // An old, mistyped or invented link (a shared URL, a notification for a
  // room that was since deleted). Checked first: signing in won't help.
  if (missing || !slug) {
    return (
      <Shell onBack={goBack} onShare={null} title="Chautari">
        <EmptyState
          kicker="Room not found"
          title="This room doesn't exist"
          description="The link may be mistyped, or the room may have been removed."
          actionLabel="See all rooms"
          onAction={() => router.replace("/chautari")}
        />
      </Shell>
    );
  }

  if (waiting && roomDetails) {
    const goLive = () => {
      const startEarly =
        roomDetails.scheduledFor &&
        new Date(roomDetails.scheduledFor).getTime() - Date.now() > 15 * 60_000;
      const run = () => {
        setStarting(true);
        setWaitingError(null);
        void startRoom(getTokenRef.current, slug)
          .then(refreshRoom)
          .catch((e: unknown) =>
            setWaitingError(
              `Could not start the room. ${e instanceof ChautariError ? e.message : "Please try again."}`,
            ),
          )
          .finally(() => setStarting(false));
      };
      if (!startEarly) return run();
      setConfirm({
        title: "Start early?",
        message: "The room is scheduled for later. Anyone waiting will be let in now.",
        cancelLabel: "Not yet",
        confirmLabel: "Go live now",
        onConfirm: run,
      });
    };
    const cancel = () =>
      setConfirm({
        title: "Cancel this room?",
        message: "It comes off the schedule for everyone.",
        cancelLabel: "Keep it",
        confirmLabel: "Cancel room",
        destructive: true,
        onConfirm: () => {
          setWaitingError(null);
          // Leave first, then refresh: refreshed here, the room reads "ended"
          // and this screen would flash "This room did not go ahead".
          return endRoom(getTokenRef.current, slug)
            .then(() => {
              router.replace("/chautari");
              void refreshRoom();
            })
            .catch((e: unknown) =>
              setWaitingError(
                `Could not cancel the room. ${e instanceof ChautariError ? e.message : "Please try again."}`,
              ),
            );
        },
      });

    return (
      <Shell onBack={goBack} onShare={share} lock={lock}>
        <WaitingRoom
          room={roomDetails}
          canStart={Boolean(details.data?.canStart)}
          starting={starting}
          onGoLive={goLive}
          onCancel={cancel}
          actionError={waitingError}
          onDismissError={() => setWaitingError(null)}
          onInvite={() => setInviteOpen(true)}
          onOpenProfile={viewProfile}
          insetsBottom={insets.bottom}
        />
        <InviteSheet
          visible={inviteOpen}
          onClose={() => setInviteOpen(false)}
          slug={slug}
          exclude={inviteExclude}
        />
        <ConfirmSheet request={confirm} onClose={() => setConfirm(null)} />
      </Shell>
    );
  }

  if (lapsed) {
    // Ended after being live (opened late from a notification or a link) is
    // not the same as a booking that never started: the server's start time
    // tells them apart.
    const wasLive = Boolean(roomDetails?.startedAt);
    return (
      <Shell onBack={goBack} onShare={null} title={title}>
        <EmptyState
          kicker="Room closed"
          title={wasLive ? "This conversation has ended" : "This room did not go ahead"}
          description={
            wasLive
              ? "The room was live earlier and has now closed."
              : "It was scheduled, but nobody started it, or it was cancelled."
          }
          actionLabel="See all rooms"
          onAction={() => router.replace("/chautari")}
        />
      </Shell>
    );
  }

  if (!liveAudioSupported) {
    return (
      <Shell onBack={back} onShare={null} title={title}>
        <EmptyState
          kicker="Chautari"
          title="Live audio needs the full app"
          description="This preview build cannot play live conversations. Install Inner Circle Nepal from the app store to listen."
        />
      </Shell>
    );
  }

  // Clerk still reading the saved sign-in (a cold start from a notification
  // or a link): wait, rather than flash "Sign in to join".
  if (!authLoaded) {
    return (
      <Shell onBack={back} onShare={null} title={title}>
        <View style={styles.authLoading}>
          <ActivityIndicator color={palette.quiet} />
        </View>
      </Shell>
    );
  }

  if (!isSignedIn) {
    return (
      <Shell onBack={back} onShare={null} title={title}>
        <EmptyState
          kicker="Chautari"
          title="Sign in to join"
          description="Chautari rooms are open to readers with an account. Listening is free."
          actionLabel="Sign in"
          onAction={() => router.push("/sign-in")}
        />
      </Shell>
    );
  }

  if (!alreadyHere && profileError) {
    return (
      <Shell onBack={back} onShare={null} title={title}>
        <ErrorState
          title="Could not load your profile"
          message="Your name in the room comes from your profile. Check your connection and try again."
          onRetry={() => void refetchProfile()}
        />
      </Shell>
    );
  }

  if (room.phase === "left") {
    return <Shell onBack={back} onShare={null} title={title} />;
  }

  // "Not started" while the details are asked again: waiting room or lapsed next.
  if (notStarted && details.isFetching) {
    return (
      <Shell onBack={back} onShare={null} title={title}>
        <View style={styles.authLoading}>
          <ActivityIndicator color={palette.quiet} />
        </View>
      </Shell>
    );
  }

  if (room.phase === "error" && room.errorReason === "invite_only") {
    // Invite only: ask, wait here, and join the moment the host says yes.
    return (
      <Shell onBack={back} onShare={null} title={title} lock={{ locked: true, busy: false }}>
        <AskToJoin slug={slug} onAdmitted={room.retry} />
      </Shell>
    );
  }

  if (room.phase === "error") {
    // The server said no (full, removed, ended…): its message, and a way on
    // that fits. Anything else was the network: retry.
    const refusal = JOIN_REFUSALS[room.errorReason ?? ""];
    return (
      <Shell onBack={back} onShare={null} title={title}>
        {refusal ? (
          <EmptyState
            kicker={refusal.kicker}
            title={refusal.title}
            description={room.error ?? ""}
            actionLabel={refusal.retry ? "Try again" : "See all rooms"}
            onAction={refusal.retry ? room.retry : () => router.replace("/chautari")}
          />
        ) : (
          <ErrorState
            title="Could not join"
            message={room.error ?? "Please try again."}
            onRetry={room.retry}
          />
        )}
      </Shell>
    );
  }

  if (room.phase === "ended") {
    const copy = END_MESSAGES[room.endReason ?? "unknown"];
    return (
      <Shell onBack={back} onShare={null} title={title}>
        {room.endReason === "connection_lost" ? (
          <ErrorState title={copy.title} message={copy.message} onRetry={room.retry} />
        ) : room.endReason === "joined_elsewhere" ? (
          <EmptyState
            kicker="Chautari"
            title={copy.title}
            description={copy.message}
            actionLabel="Rejoin here"
            onAction={room.retry}
          />
        ) : (
          <EmptyState
            kicker="Room closed"
            title={copy.title}
            description={copy.message}
            actionLabel="See all rooms"
            onAction={() => router.replace("/chautari")}
          />
        )}
      </Shell>
    );
  }

  /* -------------------------------------------------------------- live */

  const onAir = room.phase === "connected" && room.identity ? ticker : null;

  return (
    <Shell
      onBack={back}
      onShare={share}
      lock={lock}
      record={record}
      bell={bell}
      onHelp={() => setHelpOpen(true)}
      helpRef={helpTargets.ref}
    >
      <LiveChyron
        phase={room.phase}
        onAir={onAir}
        inRoom={room.members.length}
        recording={recording}
        palette={palette}
      />

      {/* Tiles present when the room opens appear without animating. */}
      <LayoutAnimationConfig skipEntering>
      <FlatList
        /* Dimmed while reconnecting: who is speaking may no longer be true. */
        style={room.phase === "reconnecting" ? styles.stale : undefined}
        data={listenerRows}
        keyExtractor={(r) => r.key}
        numColumns={LISTENER_COLUMNS}
        columnWrapperStyle={listenerRows.length > 0 ? styles.listenerCol : undefined}
        contentContainerStyle={styles.body}
        initialNumToRender={LISTENER_COLUMNS * 4}
        maxToRenderPerBatch={LISTENER_COLUMNS * 3}
        windowSize={7}
        removeClippedSubviews
        ListHeaderComponent={
          <View>
            {roomDetails?.bannerUrl ? (
              <Image
                source={{ uri: roomDetails.bannerUrl }}
                style={styles.banner}
                contentFit="cover"
                transition={150}
              />
            ) : null}
            <View style={styles.headlineRow}>
              <Text style={[styles.headline, { color: palette.ink }]} accessibilityRole="header">
                {title}
              </Text>
              {canInvite ? (
                <Pressable
                  onPress={() => setInviteOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Invite people to this room"
                  hitSlop={6}
                  style={({ pressed }) => [
                    styles.inviteBtn,
                    { borderColor: palette.rule2 },
                    pressed && styles.inviteBtnPressed,
                  ]}
                >
                  <InvitePersonIcon color={palette.ink} />
                </Pressable>
              ) : null}
            </View>

            {hostName || room.role ? (
              <View style={styles.identityRow}>
                {hostName ? (
                  <Text style={[styles.hostLine, { color: palette.ink2 }]} numberOfLines={1}>
                    Hosted by{" "}
                    <Text style={[styles.hostLineName, { color: palette.ink }]}>
                      {hostName}
                    </Text>
                  </Text>
                ) : (
                  <View style={{ flex: 1 }} />
                )}
                {room.role ? (
                  <View style={[styles.rolePill, { borderColor: palette.rule2 }]}>
                    <Text style={[styles.rolePillText, { color: palette.quiet }]}>
                      You · {myRole}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}

            <SupportersStrip
              supporters={supporters.data?.supporters ?? []}
              onPress={() => setSupportersOpen(true)}
            />

            {canModerate ? (
              <JoinRequestsStrip
                requests={joinRequests.list.data ?? []}
                onPress={() => setRequestsOpen(true)}
              />
            ) : null}

            {room.micError ? (
              <ErrorMessage
                message={room.micError}
                action={
                  room.micBlocked
                    ? { label: "Open settings", onPress: () => void Linking.openSettings() }
                    : undefined
                }
                onDismiss={room.dismissMicError}
              />
            ) : null}

            {notice ? <ErrorMessage message={notice} onDismiss={() => setNotice(null)} /> : null}

            {speakers.length > 0 ? (
              <>
                <SectionHeader
                  left={`On stage · ${speakers.length}`}
                  right="Tap anyone for options"
                  palette={palette}
                />
                <View style={styles.stage}>
                  {speakers.map((m) => (
                    <SpeakerTile
                      key={m.identity}
                      member={m}
                      blocked={blocked.has(m.identity)}
                      localImageUrl={localImageUrl}
                      onPress={openMember}
                    />
                  ))}
                </View>
              </>
            ) : null}

            {listenerRows.length > 0 ? (
              <SectionHeader
                left={`Readers in the room · ${listenerRows.length}`}
                palette={palette}
              />
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <ListenerTile
            member={item.member}
            blocked={blocked.has(item.member.identity)}
            localImageUrl={localImageUrl}
            onPress={openMember}
          />
        )}
        ListFooterComponent={
          isBusy(room.phase) ? undefined : (
            <Text style={[styles.hint, { color: palette.quiet }]}>
              {room.canPublish
                ? "Your microphone is yours to control. Mute when you are not speaking."
                : "You are listening. Raise a hand if you would like to speak."}
            </Text>
          )
        }
      />
      </LayoutAnimationConfig>

      <PersonSheet
        member={sheetMember}
        viewerCanModerate={canModerate}
        blocked={sheetMember ? blocked.has(sheetMember.identity) : false}
        localImageUrl={localImageUrl}
        onClose={() => setSheetIdentity(null)}
        onAct={confirmAct}
        onToggleBlock={toggleBlock}
        onReport={(member, reason, details) =>
          report({ kind: "person", clerkId: member.identity, roomSlug: slug }, reason, details)
        }
        onViewProfile={viewProfile}
      />

      <InviteSheet
        visible={inviteOpen && canInvite}
        onClose={() => setInviteOpen(false)}
        slug={slug}
        exclude={inviteExclude}
        membersCanInvite={
          canModerate
            ? {
                value: membersCanInvite,
                busy: settingsBusy,
                onChange: (value) => void saveSettings({ membersCanInvite: value }),
              }
            : undefined
        }
      />

      <JoinRequestsSheet
        visible={requestsOpen && canModerate}
        onClose={() => setRequestsOpen(false)}
        requests={joinRequests.list.data ?? []}
        onDecide={(requestId, approve) => joinRequests.decide.mutateAsync({ requestId, approve })}
      />

      <LeaveSheet
        key={leaveOpen ? "open" : "closed"}
        visible={leaveOpen && canModerate}
        lastInCharge={lastInCharge}
        recording={recording}
        isHost={isHost}
        ending={ending}
        onClose={() => setLeaveOpen(false)}
        onLeave={() => {
          setLeaveOpen(false);
          leaveAndBack();
        }}
        onEnd={endForEveryone}
      />

      <HandsSheet
        visible={handsOpen && canModerate}
        hands={hands}
        onClose={() => setHandsOpen(false)}
        onAccept={(m) => confirmAct(m, "approve_speaker")}
        onDecline={(m) => confirmAct(m, "deny_speaker")}
      />

      <SupportersSheet
        visible={supportersOpen}
        onClose={() => setSupportersOpen(false)}
        data={supporters.data}
        isLoading={supporters.isLoading}
        isError={supporters.isError}
        onRetry={() => void supporters.refetch()}
      />

      <GiftSheet
        visible={giftOpen && canGift}
        onClose={() => setGiftOpen(false)}
        roomSlug={slug}
        hostName={roomDetails?.host.name ?? null}
      />

      <ChatSheet
        visible={chatOpen}
        onClose={closeChat}
        chat={chat}
        myId={userId ?? null}
        myRole={room.role ? chatRole : null}
        canWrite={canChat}
        people={room.members}
        myUsername={profile?.username ?? null}
        onBlock={(message) =>
          toggleBlock({
            identity: message.authorId,
            name: message.name,
            avatarUrl: message.avatarUrl,
          })
        }
        onReport={(message, reason, details) =>
          report({ kind: "message", messageId: message.id, roomSlug: slug }, reason, details)
        }
        cannotWriteReason={
          isSignedIn ? "Join the room to chat." : "Sign in to join the chat."
        }
      />

      {effectLine ? (
        <View style={[styles.effectLine, { backgroundColor: palette.ink }]} pointerEvents="none">
          <Text style={[styles.effectLineText, { color: palette.paper }]}>👏 {effectLine}</Text>
        </View>
      ) : null}

      {shownGift ? <GiftBurst key={shownGift.key} gift={shownGift} /> : null}

      {room.phase === "connected" ? <ChatStrip chat={chat} onOpen={openChat} /> : null}

      <ReactionLayer floaters={reactions.floaters} bottom={insets.bottom + 140} />

      <RoomControls
        isHost={isHost}
        canModerate={canModerate}
        handsCount={hands.length}
        onOpenHands={() => setHandsOpen(true)}
        canPublish={room.canPublish}
        micEnabled={room.micEnabled}
        onToggleMic={room.toggleMic}
        onLeave={canModerate ? () => setLeaveOpen(true) : leaveAndBack}
        handRaised={handRaised}
        onToggleHand={() => void toggleHand()}
        onClap={() => void clap()}
        onReact={isSignedIn ? reactions.react : undefined}
        onGift={canGift ? () => setGiftOpen(true) : undefined}
        connected={room.phase === "connected"}
        insetsBottom={insets.bottom}
        helpRef={helpTargets.ref}
      />
      <ConfirmSheet request={confirm} onClose={() => setConfirm(null)} />
      {helpOpen ? (
        <RoomHelpOverlay items={helpItems} targets={helpTargets} onClose={closeHelp} />
      ) : null}
    </Shell>
  );
}

/* -------------------------------------------------------------------------- */

/**
 * The frame — top nav (back, Share) wrapping any screen content.
 *
 * The chyron under it is placed BY the body (not the shell), so error-state
 * screens that don't need a chyron can still show the top nav.
 */
function Shell({
  children,
  onBack,
  onShare,
  title,
  lock = null,
  record,
  bell,
  onHelp,
  helpRef,
}: {
  children?: React.ReactNode;
  onBack: () => void;
  onShare: null | (() => void);
  /** Only for screens that don't show the room's title themselves. */
  title?: string;
  /**
   * The room's lock. With `onToggle` (host, moderators) it is a button that
   * shows the current state; without, it only appears when the room is
   * invite only, so readers know why some can't get in.
   */
  lock?: { locked: boolean; busy: boolean; onToggle?: () => void } | null;
  /** Start or stop recording: the host and moderators in a live room. */
  record?: { recording: boolean; busy: boolean; onToggle: () => void } | null;
  /** Raised-hand notifications on or off: the host and moderators in a live room. */
  bell?: { on: boolean; onToggle: () => void } | null;
  /** The ⓘ: what every button in the room does. Only in the live room. */
  onHelp?: () => void;
  /** Lets the help overlay find the top bar's controls. */
  helpRef?: HelpTargets["ref"];
}) {
  const { palette } = useTheme();
  return (
    <View style={[styles.screen, { backgroundColor: palette.paper }]}>
      <View style={[styles.topBar, { borderBottomColor: palette.rule }]}>
        <Pressable
          ref={helpRef?.("back")}
          onPress={onBack}
          hitSlop={BACK_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Back to all Chautari rooms"
          style={styles.backBtn}
        >
          <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
            <Path
              d="M19 12H5M11 6l-6 6 6 6"
              stroke={palette.ink}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        </Pressable>
        {title ? (
          <Text
            style={[styles.topBarTitle, { color: palette.ink }]}
            numberOfLines={1}
            accessibilityRole="header"
          >
            {title}
          </Text>
        ) : (
          <View style={styles.topBarGap} />
        )}
        {onHelp ? (
          <Pressable
            onPress={onHelp}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="What the buttons do"
            style={({ pressed }) => [styles.lockBtn, pressed && styles.lockBtnPressed]}
          >
            <InfoIcon color={palette.ink} size={20} />
          </Pressable>
        ) : null}
        {record ? (
          <Pressable
            ref={helpRef?.("record")}
            onPress={record.onToggle}
            disabled={record.busy}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={record.recording ? "Stop recording" : "Start recording"}
            accessibilityState={{ busy: record.busy }}
            style={({ pressed }) => [styles.lockBtn, (pressed || record.busy) && styles.lockBtnPressed]}
          >
            {record.busy ? (
              <ActivityIndicator size="small" color={palette.ink} />
            ) : (
              <RecordIcon
                color={palette.ink}
                recordingColor={palette.red}
                recording={record.recording}
                size={20}
              />
            )}
          </Pressable>
        ) : null}
        {bell ? (
          <Pressable
            ref={helpRef?.("bell")}
            onPress={bell.onToggle}
            hitSlop={8}
            accessibilityRole="switch"
            accessibilityLabel="Raised-hand notifications"
            accessibilityHint="Notifies you when someone raises a hand while you're out of the app"
            accessibilityState={{ checked: bell.on }}
            style={({ pressed }) => [styles.lockBtn, pressed && styles.lockBtnPressed]}
          >
            <BellIcon color={palette.ink} size={19} on={bell.on} />
          </Pressable>
        ) : null}
        {lock?.onToggle ? (
          <Pressable
            ref={helpRef?.("lock")}
            onPress={lock.onToggle}
            disabled={lock.busy}
            hitSlop={8}
            accessibilityRole="switch"
            accessibilityLabel="Invite only"
            accessibilityHint={
              lock.locked ? "Lets anyone join again" : "Only invited people, or people you let in, can join"
            }
            accessibilityState={{ checked: lock.locked, disabled: lock.busy }}
            style={({ pressed }) => [styles.lockBtn, (pressed || lock.busy) && styles.lockBtnPressed]}
          >
            <LockIcon color={palette.ink} size={18} locked={lock.locked} />
          </Pressable>
        ) : lock?.locked ? (
          <View
            ref={helpRef?.("lock")}
            style={styles.lockBtn}
            accessible
            accessibilityLabel="This room is invite only"
          >
            <LockIcon color={palette.quiet} size={18} locked />
          </View>
        ) : null}
        {onShare ? (
          <Pressable
            ref={helpRef?.("share")}
            onPress={onShare}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Share this room"
            style={styles.topBtn}
          >
            <Text style={[styles.topBtnText, { color: palette.ink }]}>Share</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** A person with a plus: invite someone. Drawn to match the top bar's 1.6 strokes. */
function InvitePersonIcon({ color }: { color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path
        d="M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM3.5 20c0-3.6 2.9-6 6.5-6 1.5 0 2.9.4 4 1.2"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M18 14v6M15 17h6" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    </Svg>
  );
}

/* --------------------------------------------------------------- Live chyron */

function LiveChyron({
  phase,
  onAir,
  inRoom,
  recording,
  palette,
}: {
  phase: string;
  onAir: string | null;
  inRoom: number;
  recording: boolean;
  palette: ThemePalette;
}) {
  // Told, not only shown: recording starting or stopping is announced.
  const wasRecording = useRef(recording);
  useEffect(() => {
    if (recording === wasRecording.current) return;
    wasRecording.current = recording;
    AccessibilityInfo.announceForAccessibility(
      recording ? "This room is now being recorded." : "Recording stopped.",
    );
  }, [recording]);
  const reconnecting = phase === "reconnecting";

  /*
   * Screen readers hear the change, not just see it: losing the room and
   * getting it back are both worth interrupting for. The previous phase is
   * kept so "Reconnected" is said only after an actual reconnect.
   */
  const previous = useRef(phase);
  useEffect(() => {
    if (phase === previous.current) return;
    if (phase === "reconnecting") {
      AccessibilityInfo.announceForAccessibility("Connection lost. Reconnecting to the room.");
    } else if (phase === "connected" && previous.current === "reconnecting") {
      AccessibilityInfo.announceForAccessibility("Reconnected.");
    }
    previous.current = phase;
  }, [phase]);

  // The strip turns amber (and back) over a quarter second instead of
  // flashing: noticeable, not alarming (Reanimated, native).
  const amber = useSharedValue(reconnecting ? 1 : 0);
  useEffect(() => {
    amber.set(withTiming(reconnecting ? 1 : 0, { duration: 250 }));
  }, [reconnecting, amber]);
  const ink = palette.ink;
  const caution = palette.caution;
  const background = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(amber.get(), [0, 1], [ink, caution]),
  }));

  const parts: string[] = [];
  if (phase === "connected") parts.push("LIVE");
  else if (reconnecting) parts.push("Reconnecting…");
  else if (phase === "requesting") parts.push("CHECKING ACCESS");
  else parts.push("CONNECTING");

  if (onAir && !reconnecting) parts.push(`on air ${onAir}`);
  if (phase === "connected" && inRoom > 0) parts.push(`${inRoom} in the room`);

  /*
   * Reconnecting turns the whole strip amber with a spinner in place of the
   * red dot: the one line a reader is already looking at, changed so it
   * can't be mistaken for LIVE. The audio has stopped; the screen must say so.
   */
  return (
    <Reanimated.View style={[styles.chyron, background]}>
      {reconnecting ? (
        <ActivityIndicator size="small" color={palette.onCaution} style={styles.chyronSpinner} />
      ) : (
        <View style={[styles.chyronDot, { backgroundColor: palette.red }]} />
      )}
      <Text
        style={[styles.chyronText, { color: reconnecting ? palette.onCaution : palette.paper }]}
        numberOfLines={1}
      >
        {parts.join(" · ")}
      </Text>
      {/* At the far end, so its dot doesn't sit beside the live one. */}
      {recording ? (
        <View
          style={[styles.recBadge, { borderColor: reconnecting ? palette.onCaution : palette.red }]}
          accessible
          accessibilityLabel="Being recorded"
        >
          <View style={[styles.recDot, { backgroundColor: palette.red }]} />
          <Text style={[styles.recText, { color: reconnecting ? palette.onCaution : palette.paper }]}>
            REC
          </Text>
        </View>
      ) : null}
    </Reanimated.View>
  );
}

/**
 * Elapsed on-air time, ticking once a second.
 *
 * `start` is captured once via a useState initializer — pure, runs on first
 * render only. The label is recomputed inside the interval, so render stays
 * pure and refs/impure calls never happen during render.
 */
function useOnAirTicker(): string {
  const [start] = useState<number>(() => Date.now());
  const [label, setLabel] = useState<string>(() => formatElapsed(0));
  useEffect(() => {
    const id = setInterval(() => {
      setLabel(formatElapsed(Date.now() - start));
    }, 1000);
    return () => clearInterval(id);
  }, [start]);
  return label;
}

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/* --------------------------------------------------------- Section header */

function SectionHeader({
  left,
  right,
  palette,
}: {
  left: string;
  right?: string;
  palette: ThemePalette;
}) {
  return (
    <View style={[styles.sectionHeader, { borderBottomColor: palette.ink }]}>
      <Text style={[styles.sectionLeft, { color: palette.ink }]}>{left}</Text>
      {right ? (
        <Text style={[styles.sectionRight, { color: palette.quiet }]}>{right}</Text>
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------------- styles */

const styles = StyleSheet.create({
  recBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: 3,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  recDot: { width: 6, height: 6, borderRadius: 3 },
  recText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 10,
    letterSpacing: 1.2,
  },
  authLoading: { flex: 1, alignItems: "center", justifyContent: "center" },
  effectLine: {
    alignSelf: "center",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    marginBottom: 8,
  },
  effectLineText: { fontFamily: fontFamilies.sansMedium, fontSize: 13 },
  screen: { flex: 1 },

  topBar: {
    height: 48,
    paddingHorizontal: spacing.gutter,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: 1,
  },
  topBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 44,
    justifyContent: "center",
  },
  // The arrow is drawn 5 pt inside its 24 pt box: pulled out to the margin.
  backBtn: { marginLeft: -5, marginRight: -4, minHeight: 44, justifyContent: "center" },
  topBarGap: { flex: 1 },
  lockBtn: { width: 36, minHeight: 44, alignItems: "center", justifyContent: "center" },
  lockBtnPressed: { opacity: 0.5 },
  topBtnText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 11,
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  topBarTitle: {
    flex: 1,
    fontFamily: fontFamilies.serifMedium,
    fontSize: 15,
    letterSpacing: -0.2,
  },

  chyron: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.gutter,
    paddingVertical: 9,
    // The height with the REC badge, so nothing moves when it appears.
    minHeight: 38,
    gap: 8,
  },
  chyronDot: { width: 7, height: 7, borderRadius: 3.5 },
  // The small spinner is ~20 pt; scaled down to sit where the 7 pt dot does.
  chyronSpinner: { marginHorizontal: -4, transform: [{ scale: 0.7 }] },
  chyronText: {
    flex: 1,
    fontFamily: fontFamilies.sansMedium,
    fontSize: 10.5,
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },

  body: { paddingHorizontal: spacing.gutter, paddingTop: 18, paddingBottom: 30 },
  stale: { opacity: 0.5 },

  // Bleeds to the screen edges past the list's side padding.
  banner: {
    marginHorizontal: -spacing.gutter,
    marginTop: -18,
    marginBottom: 16,
    aspectRatio: 16 / 9,
  },
  headlineRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  inviteBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  inviteBtnPressed: { opacity: 0.6 },
  headline: {
    flex: 1,
    fontFamily: fontFamilies.serifLight,
    fontSize: 26,
    lineHeight: 31,
    letterSpacing: -0.5,
    marginTop: 4,
  },
  identityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 12,
    flexWrap: "wrap",
  },
  hostLine: { flex: 1, fontFamily: fontFamilies.serifRegular, fontSize: 14.5 },
  hostLineName: { fontFamily: fontFamilies.serifMedium },
  rolePill: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  rolePillText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 9.5,
    letterSpacing: 1.1,
    textTransform: "uppercase",
  },


  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    marginTop: 24,
    paddingBottom: 6,
    borderBottomWidth: 1,
  },
  sectionLeft: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 11,
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  sectionRight: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 11,
    letterSpacing: 0.6,
  },

  stage: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: 8,
  },
  listenerCol: {
    marginTop: 8,
  },
  hint: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 26,
  },

  pressed: { opacity: 0.75 },
});
