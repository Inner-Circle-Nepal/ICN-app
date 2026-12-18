import { describe, expect, it } from "vitest";

import { recordingQuestion } from "@/features/chautari/recordingQuestion";

const base = {
  connected: true,
  recording: true,
  agreed: false,
  isHost: false,
  onStage: false,
  waitingToSpeak: false,
};

describe("recordingQuestion", () => {
  it("asks people on stage whether to stay", () => {
    expect(recordingQuestion({ ...base, onStage: true })).toBe("stage");
  });

  it("asks people whose hand was already up", () => {
    expect(recordingQuestion({ ...base, waitingToSpeak: true })).toBe("hand");
  });

  it("leaves listeners alone", () => {
    expect(recordingQuestion(base)).toBeNull();
  });

  it("never asks the host, or anyone who already agreed", () => {
    expect(recordingQuestion({ ...base, onStage: true, isHost: true })).toBeNull();
    expect(recordingQuestion({ ...base, onStage: true, agreed: true })).toBeNull();
  });

  it("asks nothing when nothing records, or while not connected", () => {
    expect(recordingQuestion({ ...base, onStage: true, recording: false })).toBeNull();
    expect(recordingQuestion({ ...base, onStage: true, connected: false })).toBeNull();
  });
});
