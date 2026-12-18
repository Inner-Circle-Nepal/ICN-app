import React from "react";

import { ConfirmSheet, type ConfirmRequest } from "@/components/ConfirmSheet";
import { useToast } from "@/components/Toast";
import { useActiveRoom } from "@/features/chautari/ActiveRoom";
import { ChautariError } from "@/lib/api/chautari";

/**
 * Asks people on stage, or with a hand up, about a recording that started.
 * Mounted once for the whole app, beside MiniRoomBar: someone on stage may be
 * reading a story when it starts. Closing it without an answer leaves the mic
 * off; tapping the mic asks again.
 */
export function RecordingQuestionSheet() {
  const { room } = useActiveRoom();
  const toast = useToast();

  const question = room?.recordingQuestion ?? null;
  const me = room?.members.find((m) => m.isLocal);
  const isModerator = me?.isModerator || room?.role === "moderator";

  const answer = async (consent: boolean) => {
    try {
      await room?.answerRecordingQuestion(consent);
      if (question === "stage" && !consent) {
        toast.show({ icon: "info", message: "You've left the stage. You're listening now." });
      }
    } catch (e) {
      toast.show({
        icon: "info",
        message: e instanceof ChautariError ? e.message : "Couldn't send your answer. Try again.",
      });
    }
  };

  const request: ConfirmRequest | null =
    question === "stage"
      ? {
          title: "Stay on stage while it records?",
          message:
            "This room is being recorded. If you stay, your voice will be in the recording, and the host can share it. If you leave the stage, you can keep listening" +
            (isModerator ? ", but you'll stop being a moderator." : ".") +
            " Your mic is off until you answer.",
          cancelLabel: "Leave stage",
          confirmLabel: "Stay on stage",
          onCancel: () => answer(false),
          onConfirm: () => answer(true),
        }
      : question === "hand"
        ? {
            title: "Keep your hand up?",
            message:
              "This room is now being recorded. If you're brought on stage, your voice will be in the recording, and the host can share it.",
            cancelLabel: "Lower hand",
            confirmLabel: "Keep it up",
            onCancel: () => answer(false),
            onConfirm: () => answer(true),
          }
        : null;

  return <ConfirmSheet request={request} onClose={() => room?.putOffRecordingQuestion()} />;
}
