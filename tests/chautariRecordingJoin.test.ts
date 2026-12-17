import { describe, expect, it } from "vitest";

import { recordingJoinStep } from "@/features/chautari/recordingJoin";

const base = {
  hinted: false,
  recording: undefined as boolean | undefined,
  fetching: false,
  failed: false,
  isHost: false,
  agreed: false,
};

describe("recordingJoinStep", () => {
  it("asks before joining a room that is being recorded", () => {
    expect(recordingJoinStep({ ...base, recording: true })).toBe("ask");
  });

  it("joins a room that isn't, without waiting for its details", () => {
    expect(recordingJoinStep({ ...base, recording: false })).toBe("join");
    expect(recordingJoinStep({ ...base, fetching: true })).toBe("join");
  });

  it("waits for the details when the list showed it recording", () => {
    expect(recordingJoinStep({ ...base, hinted: true, fetching: true })).toBe("wait");
    // Details cached from before the recording began don't count as an answer.
    expect(recordingJoinStep({ ...base, hinted: true, recording: false, fetching: true })).toBe("wait");
  });

  it("believes the details over an old list", () => {
    expect(recordingJoinStep({ ...base, hinted: true, recording: false })).toBe("join");
    expect(recordingJoinStep({ ...base, hinted: true, recording: true })).toBe("ask");
  });

  it("falls back to the list when the details can't be fetched", () => {
    expect(recordingJoinStep({ ...base, hinted: true, failed: true })).toBe("ask");
    expect(recordingJoinStep({ ...base, hinted: true, recording: false, failed: true })).toBe("ask");
    expect(recordingJoinStep({ ...base, failed: true })).toBe("join");
  });

  it("never asks the host, or anyone twice", () => {
    expect(recordingJoinStep({ ...base, recording: true, isHost: true })).toBe("join");
    expect(recordingJoinStep({ ...base, recording: true, agreed: true })).toBe("join");
  });
});
