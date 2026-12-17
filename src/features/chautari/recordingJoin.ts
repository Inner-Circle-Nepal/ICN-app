/**
 * Joining a room that is being recorded: ask first (decided 2026-12-04).
 * React-free, so it can be tested.
 */

export type RecordingJoinStep =
  /** Nothing to ask: join as usual. */
  | "join"
  /** The list showed it recording; wait for the room's own details to confirm. */
  | "wait"
  /** Recording now: ask before entering. */
  | "ask";

export function recordingJoinStep({
  hinted,
  recording,
  fetching,
  failed,
  isHost,
  agreed,
}: {
  /** The room list showed it being recorded (up to a minute old). */
  hinted: boolean;
  /** What the room's details say; undefined until they load. */
  recording: boolean | undefined;
  /** The details are being fetched. */
  fetching: boolean;
  /** The details couldn't be fetched, so what we have may be old. */
  failed: boolean;
  /** The host is never asked: it's their recording. */
  isHost: boolean;
  /** They already said yes on this screen. */
  agreed: boolean;
}): RecordingJoinStep {
  if (agreed || isHost) return "join";
  // Only a hinted room waits: the rest join without an extra round trip.
  if (hinted && fetching) return "wait";
  const now = failed || recording === undefined ? hinted || recording === true : recording;
  return now ? "ask" : "join";
}
