/**
 * Who has to answer about being recorded, while a room records (decided
 * 2026-12-04). React-free, so it can be tested.
 */

/** "stage": stay on stage or just listen. "hand": keep the hand up or lower it. */
export type RecordingQuestion = "stage" | "hand";

export function recordingQuestion({
  connected,
  recording,
  agreed,
  isHost,
  onStage,
  waitingToSpeak,
}: {
  connected: boolean;
  recording: boolean;
  /** Already agreed in this room: asked once per room. */
  agreed: boolean;
  /** Never asked: it's their room and their recording. */
  isHost: boolean;
  onStage: boolean;
  /** Their hand was already up when the recording started. */
  waitingToSpeak: boolean;
}): RecordingQuestion | null {
  if (!connected || !recording || agreed || isHost) return null;
  if (onStage) return "stage";
  return waitingToSpeak ? "hand" : null;
}
