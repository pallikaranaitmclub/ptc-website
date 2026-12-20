"use server";

import { formDataToRaw } from "@/lib/forms/pipeline";
import { ROOM_MESSAGES } from "@/lib/feedback/messages";
import { castVote, rateMeeting, submitSlip, type RateState, type SlipState, type VoteState } from "@/lib/feedback/room-pipeline";
import { roomDeps } from "@/lib/feedback/runtime";
import { isRoomCode } from "@/lib/feedback/types";

/**
 * The three forms of /m/<code>. The code is bound on the page; a malformed
 * one is refused before anything is read. Every step is in room-pipeline.ts.
 */

const notActive = { status: "error" as const, message: ROOM_MESSAGES.notActive, fieldErrors: {} };

export async function voteAction(code: string, _prev: VoteState, fd: FormData): Promise<VoteState> {
  if (!isRoomCode(code)) return { ...notActive, myVotes: [] };
  return castVote(code, formDataToRaw(fd), await roomDeps(code));
}

export async function slipAction(code: string, _prev: SlipState, fd: FormData): Promise<SlipState> {
  if (!isRoomCode(code)) return notActive;
  return submitSlip(code, formDataToRaw(fd), await roomDeps(code));
}

export async function rateAction(code: string, _prev: RateState, fd: FormData): Promise<RateState> {
  if (!isRoomCode(code)) return notActive;
  return rateMeeting(code, formDataToRaw(fd), await roomDeps(code));
}
