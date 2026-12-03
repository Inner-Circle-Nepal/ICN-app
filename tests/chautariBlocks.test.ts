import { beforeEach, describe, expect, it, vi } from "vitest";

const store: Record<string, string> = {};
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: vi.fn(async (key: string) => store[key] ?? null),
    setItem: vi.fn(async (key: string, value: string) => {
      store[key] = value;
    }),
    removeItem: vi.fn(async (key: string) => {
      delete store[key];
    }),
  },
}));

import {
  blockPerson,
  getBlockedIdentities,
  getBlockedPeople,
  onBlockedPeopleChange,
  parseBlockedPeople,
  unblockPerson,
} from "@/lib/storage/chautariBlocks";

const V1 = "icn-chautari-blocked-v1";
const V2 = "icn-chautari-blocked-v2";

beforeEach(() => {
  for (const key of Object.keys(store)) delete store[key];
});

describe("blocked people on this phone", () => {
  it("starts empty", async () => {
    expect(await getBlockedPeople()).toEqual([]);
  });

  it("remembers who was blocked, with their name and picture", async () => {
    await blockPerson({
      identity: "user_a",
      name: "Asha",
      username: "asha",
      avatarUrl: "https://media.icn.news/avatars/a.jpg",
    });
    const [asha] = await getBlockedPeople();
    expect(asha).toMatchObject({ identity: "user_a", name: "Asha", username: "asha" });
    expect(asha.blockedAt).toBeTruthy();
    expect(await getBlockedIdentities()).toEqual(new Set(["user_a"]));
  });

  it("lists the most recent first, and never twice", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
    await blockPerson({ identity: "user_a", name: "Asha" });
    vi.setSystemTime(new Date("2026-12-02T10:00:00Z"));
    await blockPerson({ identity: "user_b", name: "Bikash" });
    vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
    await blockPerson({ identity: "user_a", name: "Asha K." });
    vi.useRealTimers();

    const people = await getBlockedPeople();
    expect(people.map((p) => p.identity)).toEqual(["user_a", "user_b"]);
    expect(people[0].name).toBe("Asha K.");
  });

  it("unblocks", async () => {
    await blockPerson({ identity: "user_a", name: "Asha" });
    await blockPerson({ identity: "user_b", name: "Bikash" });
    await unblockPerson("user_a");
    expect(await getBlockedIdentities()).toEqual(new Set(["user_b"]));
  });

  it("tells listeners about every change, wherever it was made", async () => {
    const heard = vi.fn();
    const off = onBlockedPeopleChange(heard);
    await blockPerson({ identity: "user_a" });
    await unblockPerson("user_a");
    off();
    await blockPerson({ identity: "user_b" });
    expect(heard).toHaveBeenCalledTimes(2);
    expect(heard.mock.calls[1][0]).toEqual([]);
  });

  it("doesn't lose a change when two happen at once", async () => {
    await Promise.all([
      blockPerson({ identity: "user_a" }),
      blockPerson({ identity: "user_b" }),
      blockPerson({ identity: "user_c" }),
    ]);
    expect(await getBlockedIdentities()).toEqual(new Set(["user_a", "user_b", "user_c"]));
  });
});

describe("blocks from before names were kept", () => {
  it("carries them over without a name, and stops using the old list", async () => {
    store[V1] = JSON.stringify(["user_old", "user_old", 42, ""]);
    const people = await getBlockedPeople();
    expect(people).toEqual([
      { identity: "user_old", name: null, username: null, avatarUrl: null, blockedAt: null },
    ]);
    expect(store[V1]).toBeUndefined();
    expect(JSON.parse(store[V2])).toHaveLength(1);
  });

  it("lists new blocks above the old ones", async () => {
    store[V1] = JSON.stringify(["user_old"]);
    await blockPerson({ identity: "user_new", name: "Nima" });
    expect((await getBlockedPeople()).map((p) => p.identity)).toEqual(["user_new", "user_old"]);
  });
});

describe("reading what's stored", () => {
  it("skips broken entries and duplicates", () => {
    const raw = JSON.stringify([
      { identity: "user_a", name: "Asha", avatarUrl: 5 },
      { identity: "user_a", name: "Again" },
      { name: "no identity" },
      null,
      "user_b",
    ]);
    expect(parseBlockedPeople(raw)).toEqual([
      { identity: "user_a", name: "Asha", username: null, avatarUrl: null, blockedAt: null },
    ]);
  });

  it("treats garbage as an empty list, and nothing stored as not yet migrated", () => {
    expect(parseBlockedPeople("{not json")).toEqual([]);
    expect(parseBlockedPeople(JSON.stringify({ a: 1 }))).toEqual([]);
    expect(parseBlockedPeople(null)).toBeNull();
  });
});
