import { describe, expect, it } from "vitest";

import {
  insertMention,
  mentionCandidates,
  mentionQuery,
  type PickerMember,
} from "@/features/chautari/mentionPicker";

const person = (username: string | null, name: string, over: Partial<PickerMember> = {}): PickerMember => ({
  identity: `user_${username ?? name}`,
  name,
  username,
  avatarUrl: null,
  isLocal: false,
  ...over,
});

describe("mentionQuery", () => {
  it("finds the @word at the cursor", () => {
    expect(mentionQuery("@", 1)).toEqual({ start: 0, query: "" });
    expect(mentionQuery("hi @Ra", 6)).toEqual({ start: 3, query: "ra" });
    expect(mentionQuery("hi @ra and more", 6)).toEqual({ start: 3, query: "ra" });
  });

  it("ignores an @ inside a word, or a finished one", () => {
    expect(mentionQuery("news@ra", 7)).toBeNull();
    expect(mentionQuery("hi @ram ", 8)).toBeNull();
    expect(mentionQuery("hello", 5)).toBeNull();
  });
});

describe("mentionCandidates", () => {
  const room = [
    person("me", "Me", { isLocal: true }),
    person("ram_k", "Ram Karki"),
    person("sita", "Sita Rai"),
    person("bikram", "Bikram"),
    person(null, "Guest"),
  ];

  it("offers everyone in the room with a username, except you", () => {
    expect(mentionCandidates(room, "").map((m) => m.username)).toEqual(["bikram", "ram_k", "sita"]);
  });

  it("puts names and usernames that start with the query first", () => {
    expect(mentionCandidates(room, "ra").map((m) => m.username)).toEqual(["ram_k", "sita", "bikram"]);
    expect(mentionCandidates(room, "kar").map((m) => m.username)).toEqual(["ram_k"]);
  });

  it("drops people who don't match, and keeps to the limit", () => {
    expect(mentionCandidates(room, "zz")).toEqual([]);
    expect(mentionCandidates(room, "", 2)).toHaveLength(2);
  });

  it("lists someone once, even if LiveKit has them twice", () => {
    const twice = [person("sita", "Sita Rai"), person("sita", "Sita Rai", { identity: "user_sita_2" })];
    expect(mentionCandidates(twice, "")).toHaveLength(1);
  });
});

describe("insertMention", () => {
  it("replaces the @word and puts the cursor after a space", () => {
    expect(insertMention("hi @ra", 3, 6, "ram_k")).toEqual({ text: "hi @ram_k ", cursor: 10 });
  });

  it("keeps what follows, replacing the rest of a half-typed word", () => {
    expect(insertMention("@ra what do you think", 0, 3, "ram_k")).toEqual({
      text: "@ram_k what do you think",
      cursor: 7,
    });
    expect(insertMention("@raXX more", 0, 3, "ram_k")).toEqual({ text: "@ram_k more", cursor: 7 });
  });
});
