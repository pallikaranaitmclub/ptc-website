"use server";

import { ROOM_MESSAGES } from "@/lib/feedback/messages";
import { isRoomCode } from "@/lib/feedback/types";
import { formDataToRaw } from "@/lib/forms/pipeline";
import { guestCheckIn, memberCheckIn, type CheckInState } from "@/lib/meeting-day/check-in";
import { checkInDeps } from "@/lib/meeting-day/runtime";

/**
 * The Check in tab of /m/<code>. The code is bound on the page; a malformed
 * one is refused before anything is read. Every step is in check-in.ts.
 */

const notActive: CheckInState = { status: "error", message: ROOM_MESSAGES.notActive, fieldErrors: {} };

export async function memberCheckInAction(code: string, _prev: CheckInState, _fd: FormData): Promise<CheckInState> {
  if (!isRoomCode(code)) return notActive;
  return memberCheckIn(code, await checkInDeps());
}

export async function guestCheckInAction(code: string, _prev: CheckInState, fd: FormData): Promise<CheckInState> {
  if (!isRoomCode(code)) return notActive;
  return guestCheckIn(code, formDataToRaw(fd), await checkInDeps());
}
