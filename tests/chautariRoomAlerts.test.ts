import { describe, expect, it } from "vitest";

import type { ChatMessage } from "@/features/chautari/chat";
import {
  handAlertBody,
  handAlertsOn,
  onHandAlertsChange,
  setHandAlerts,
  handsRaisedSince,
  isChatInView,
  isMentionOf,
  mentionBody,
  mentionParts,
  mentions,
  raisedHands,
  runsRoom,
  setChatInView,
  type AlertMember,
} from "@/features/chautari/roomAlerts";

const member = (over: Partial<AlertMember> = {}): AlertMember => ({
  identity: "user_a",
  name: "Sita",
  isLocal: false,
  handRaised: false,
  isModerator: false,
  ...over,
});

const message = (over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: "m1",
  authorId: "user_sita",
  name: "Sita",
  avatarUrl: null,
  role: "listener",
  text: "hello @ram",
  sentAt: "2026-12-22T10:00:00Z",
  ...over,
});

describe("who answers hands", () => {
  it("is the host and moderators", () => {
    expect(runsRoom("host", [])).toBe(true);
    expect(runsRoom("moderator", [])).toBe(true);
    expect(runsRoom("speaker", [])).toBe(false);
    expect(runsRoom("listener", [])).toBe(false);
  });

  it("includes someone made a moderator mid-room", () => {
    expect(runsRoom("listener", [member({ isLocal: true, isModerator: true })])).toBe(true);
    expect(runsRoom("listener", [member({ isModerator: true })])).toBe(false);
  });
});

describe("raised hands", () => {
  const room = [
    member({ identity: "me", isLocal: true, handRaised: true }),
    member({ identity: "a", name: "Sita", handRaised: true }),
    member({ identity: "b", name: "Ram", handRaised: false }),
  ];

  it("counts everyone else's hands, never your own", () => {
    expect([...raisedHands(room)]).toEqual(["a"]);
  });

  it("finds only hands that went up since", () => {
    expect(handsRaisedSince(new Set(), room).map((m) => m.identity)).toEqual(["a"]);
    expect(handsRaisedSince(new Set(["a"]), room)).toEqual([]);
  });

  it("says who, and how many are waiting", () => {
    expect(handAlertBody("Sita", 1)).toBe("Sita raised a hand");
    expect(handAlertBody("Sita", 2)).toBe("Sita and 1 other want to speak");
    expect(handAlertBody("Sita", 4)).toBe("Sita and 3 others want to speak");
  });
});

describe("mentions", () => {
  it("finds a whole @handle, in any case", () => {
    expect(mentions("hello @ram", "ram")).toBe(true);
    expect(mentions("@Ram what do you think?", "ram")).toBe(true);
    expect(mentions("thanks @ram!", "ram")).toBe(true);
    expect(mentions("(@ram_1)", "ram_1")).toBe(true);
  });

  it("ignores longer handles, addresses and bare names", () => {
    expect(mentions("hello @ramesh", "ram")).toBe(false);
    expect(mentions("write to news@ram.com", "ram")).toBe(false);
    expect(mentions("ram, are you there", "ram")).toBe(false);
    expect(mentions("@ramesh and @ram", "ram")).toBe(true);
  });

  it("needs a username", () => {
    expect(mentions("hello @ram", null)).toBe(false);
    expect(mentions("hello @", "")).toBe(false);
  });
});

describe("which messages alert", () => {
  const me = { identity: "user_ram", username: "ram" };

  it("a message naming you", () => {
    expect(isMentionOf(message(), me, new Set())).toBe(true);
  });

  it("not your own, a gift, or from someone you blocked", () => {
    expect(isMentionOf(message({ authorId: "user_ram" }), me, new Set())).toBe(false);
    expect(
      isMentionOf(message({ gift: { giftId: "g", name: "Rose", nameNe: null } }), me, new Set()),
    ).toBe(false);
    expect(isMentionOf(message(), me, new Set(["user_sita"]))).toBe(false);
  });

  it("shortens long messages for the notification", () => {
    expect(mentionBody("  hi\n\n@ram  ")).toBe("hi @ram");
    expect(mentionBody("x".repeat(200), 10)).toBe(`${"x".repeat(9)}…`);
  });
});

describe("highlighting your own @username", () => {
  it("cuts the message around your handle, as written", () => {
    expect(mentionParts("hi @Ram, and @ram again", "ram")).toEqual([
      { text: "hi ", me: false },
      { text: "@Ram", me: true },
      { text: ", and ", me: false },
      { text: "@ram", me: true },
      { text: " again", me: false },
    ]);
  });

  it("leaves other handles and messages plain", () => {
    expect(mentionParts("hi @ramesh", "ram")).toEqual([{ text: "hi @ramesh", me: false }]);
    expect(mentionParts("hi @sita", "ram")).toEqual([{ text: "hi @sita", me: false }]);
    expect(mentionParts("@ram", null)).toEqual([{ text: "@ram", me: false }]);
  });
});

describe("the chat in view", () => {
  it("is the room whose chat is open", () => {
    setChatInView("tea-talk");
    expect(isChatInView("tea-talk")).toBe(true);
    expect(isChatInView("other")).toBe(false);
    setChatInView(null);
    expect(isChatInView("tea-talk")).toBe(false);
  });
});

describe("the hands bell", () => {
  it("starts off, and stays as set for every room", () => {
    expect(handAlertsOn()).toBe(false);
    setHandAlerts(true);
    expect(handAlertsOn()).toBe(true);
    setHandAlerts(false);
    expect(handAlertsOn()).toBe(false);
  });

  it("tells listeners about real changes only", () => {
    let calls = 0;
    const stop = onHandAlertsChange(() => calls++);
    setHandAlerts(true);
    setHandAlerts(true);
    setHandAlerts(false);
    stop();
    setHandAlerts(true);
    expect(calls).toBe(2);
    setHandAlerts(false);
  });
});
