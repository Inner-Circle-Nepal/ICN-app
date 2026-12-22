import { useEffect, useRef } from "react";
import { AppState } from "react-native";

import { useToast } from "@/components/Toast";
import { dismissRoomAlerts, showRoomAlert } from "@/lib/notifications/local";
import { getBlockedIdentities, onBlockedPeopleChange } from "@/lib/storage/chautariBlocks";
import {
  handAlertBody,
  handAlertsOn,
  handsRaisedSince,
  isChatInView,
  isMentionOf,
  mentionBody,
  raisedHands,
  runsRoom,
} from "./roomAlerts";
import { loadHandAlerts } from "./handAlertsSetting";
import type { ChautariRoomState } from "./useChautariRoom";

/**
 * Raised hands and @mentions from the room the reader is in, while it runs
 * (mounted by `ActiveRoomProvider`, so it follows the room off its screen).
 * Rules and the reasons for them: `roomAlerts.ts`.
 *
 * "In the background" is any app state but `active`. The JavaScript keeps
 * running there because the room keeps the app alive (Android's foreground
 * service, iOS's audio background mode). Coming back, or leaving the room,
 * takes this room's alerts off the shade.
 */
export function useRoomAlerts({
  slug,
  title,
  room,
  myIdentity,
  myUsername,
}: {
  slug: string;
  title: string;
  room: ChautariRoomState;
  myIdentity: string | null | undefined;
  myUsername: string | null | undefined;
}): void {
  const toast = useToast();
  const handsId = `chautari-hands:${slug}`;
  const mentionId = `chautari-mention:${slug}`;
  const path = `/chautari/${encodeURIComponent(slug)}`;

  const appState = useRef(AppState.currentState);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      appState.current = next;
      if (next === "active") void dismissRoomAlerts([handsId, mentionId]);
    });
    return () => {
      sub.remove();
      void dismissRoomAlerts([handsId, mentionId]);
    };
  }, [handsId, mentionId]);

  // The bell is remembered on the phone: read it once, the first time a room runs.
  useEffect(() => loadHandAlerts(), []);

  // Read by the packet listener below; kept current after each render.
  const titleRef = useRef(title);
  const meRef = useRef({ identity: myIdentity, username: myUsername });
  useEffect(() => {
    titleRef.current = title;
    meRef.current = { identity: myIdentity, username: myUsername };
  }, [title, myIdentity, myUsername]);

  // Mentions from people the reader blocked never alert.
  const blockedRef = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    void getBlockedIdentities().then((ids) => {
      blockedRef.current = ids;
    });
    return onBlockedPeopleChange((people) => {
      blockedRef.current = new Set(people.map((p) => p.identity));
    });
  }, []);

  /*
   * Hands, for a host or moderator who turned the bell on. The first look
   * after (re)connecting is only a baseline: hands already up when the host
   * arrives, or seen again after a reconnect, are not news.
   */
  const { members, role, phase } = room;
  const runs = runsRoom(role, members);
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (phase !== "connected") {
      known.current = null;
      return;
    }
    const now = raisedHands(members);
    const before = known.current;
    known.current = now;
    if (!before || !runs || !handAlertsOn() || appState.current === "active") return;
    const fresh = handsRaisedSince(before, members);
    const newest = fresh[fresh.length - 1];
    if (!newest) return;
    void showRoomAlert({
      id: handsId,
      title: titleRef.current,
      body: handAlertBody(newest.name, now.size),
      path,
    });
  }, [members, runs, phase, handsId, path]);

  // Mentions: only live messages, never the history loaded on joining.
  const { onChatPacket } = room;
  useEffect(
    () =>
      onChatPacket((packet) => {
        if (packet.type !== "message") return;
        const m = packet.message;
        if (!isMentionOf(m, meRef.current, blockedRef.current)) return;
        if (appState.current === "active") {
          if (!isChatInView(slug)) toast.show({ message: `${m.name} mentioned you in chat`, icon: "bell" });
          return;
        }
        void showRoomAlert({
          id: mentionId,
          title: `${m.name} mentioned you`,
          body: mentionBody(m.text),
          path,
        });
      }),
    [onChatPacket, slug, toast, mentionId, path],
  );
}
