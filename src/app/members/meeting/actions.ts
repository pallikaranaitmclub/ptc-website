"use server";

import { revalidatePath } from "next/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { ROOM_MESSAGES } from "@/lib/feedback/messages";
import { isRoomError } from "@/lib/feedback/types";
import { MAX_DURATION_SECONDS, MAX_LIMIT_SECONDS } from "@/lib/meeting-day/logic";
import { DAY_MESSAGES, dayErrorMessage } from "@/lib/meeting-day/messages";
import { daySession } from "@/lib/meeting-day/runtime";
import { isFillerWord, isTimerKind, type DaySessionDoors, type FillerCounts, type FillerWord } from "@/lib/meeting-day/types";

/**
 * The attendance panel (host screen and admin meeting page) and the Timer's
 * and Ah-Counter's screens. The database decides who may: the meeting's
 * Toastmaster of the Day, the role holder, or an admin; every action asks it
 * again. Each write is in the audit log (database triggers).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROW_KEY = /^(slot|t360|cand|entry):[0-9A-Za-z_-]{1,64}$/;
const NAME_MAX = 100;
const text = (fd: FormData, name: string) => {
  const v = fd.get(name);
  return typeof v === "string" ? v : "";
};
const validNumber = (n: number) => Number.isInteger(n) && n >= 1 && n <= 999999;

async function doors(): Promise<DaySessionDoors | string> {
  const s = await daySession();
  if (s.state === "signed_in") return s.doors;
  return s.state === "signed_out" ? ROOM_MESSAGES.signedOut : ROOM_MESSAGES.unavailable;
}

function refresh(number: number) {
  revalidatePath(`/members/host/${number}`);
  revalidatePath(`/members/meeting/${number}/timer`);
  revalidatePath(`/members/meeting/${number}/ah-counter`);
  revalidatePath("/admin/meetings/[id]", "page");
}

async function run(number: number, step: (d: DaySessionDoors) => Promise<string>, field?: string): Promise<AdminActionState> {
  if (!validNumber(number)) return failed(ROOM_MESSAGES.meetingNotFound);
  const d = await doors();
  if (typeof d === "string") return failed(d);
  try {
    const message = await step(d);
    refresh(number);
    return done(message);
  } catch (e) {
    const message = dayErrorMessage(e);
    return field && isRoomError(e) && e.reason === "invalid_input" && e.detail === field ? failed(message, { [field]: message }) : failed(message);
  }
}

// Attendance ------------------------------------------------------------------------------

export async function markPresentAction(number: number, _prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const personId = text(fd, "person_id");
  if (!UUID.test(personId)) return failed(DAY_MESSAGES.entryNotFound);
  return run(number, async (d) => {
    await d.markPresent(number, personId);
    const name = await d
      .attendance(number)
      .then((a) => a.membersIn.find((m) => m.personId === personId)?.fullName)
      .catch(() => undefined);
    return name ? `Marked ${name} present.` : "Marked present.";
  });
}

export async function unmarkPresentAction(number: number, _prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const personId = text(fd, "person_id");
  if (!UUID.test(personId)) return failed(DAY_MESSAGES.entryNotFound);
  return run(number, async (d) => {
    await d.unmarkPresent(number, personId);
    return "Taken off the attendance.";
  });
}

// Timer -----------------------------------------------------------------------------------

export type SheetResult = { ok: true } | { ok: false; message: string };

/** Saves one row's limits and time (seconds). Called straight from the Timer's screen. */
export async function timerSaveAction(
  number: number,
  input: { rowKey: string; green: number; yellow: number; red: number; duration: number | null },
): Promise<SheetResult> {
  const { rowKey, green, yellow, red, duration } = input;
  if (!validNumber(number)) return { ok: false, message: ROOM_MESSAGES.meetingNotFound };
  if (typeof rowKey !== "string" || !ROW_KEY.test(rowKey)) return { ok: false, message: DAY_MESSAGES.entryNotFound };
  const limitOk = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_LIMIT_SECONDS;
  if (!limitOk(green) || !limitOk(yellow) || !limitOk(red) || !(green <= yellow && yellow <= red)) return { ok: false, message: DAY_MESSAGES.limits };
  if (duration !== null && !(typeof duration === "number" && Number.isInteger(duration) && duration >= 0 && duration <= MAX_DURATION_SECONDS)) {
    return { ok: false, message: DAY_MESSAGES.duration };
  }
  const d = await doors();
  if (typeof d === "string") return { ok: false, message: d };
  try {
    await d.timerSave(number, rowKey, { green, yellow, red }, duration);
  } catch (e) {
    return { ok: false, message: dayErrorMessage(e) };
  }
  refresh(number);
  return { ok: true };
}

const rowName = (fd: FormData) => text(fd, "name").replace(/\s+/g, " ").trim();

export async function timerAddAction(number: number, _prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const name = rowName(fd);
  const kind = text(fd, "kind");
  if (!name || [...name].length > NAME_MAX) return failed(DAY_MESSAGES.rowName, { name: DAY_MESSAGES.rowName });
  if (!isTimerKind(kind)) return failed(DAY_MESSAGES.chooseKind, { kind: DAY_MESSAGES.chooseKind });
  return run(
    number,
    async (d) => {
      await d.timerAdd(number, name, kind);
      return `Added ${name}.`;
    },
    "name",
  );
}

export async function timerRemoveAction(number: number, _prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const id = text(fd, "entry_id");
  if (!UUID.test(id)) return failed(DAY_MESSAGES.entryNotFound);
  return run(number, async (d) => {
    await d.timerRemove(id);
    return "Row removed.";
  });
}

// Ah-Counter ------------------------------------------------------------------------------

export type BumpResult = { ok: true; counts: FillerCounts } | { ok: false; message: string };

/** One tap: plus one (or minus one) for a word on a row. Called straight from the Ah-Counter's screen. */
export async function ahBumpAction(number: number, rowKey: string, word: FillerWord, delta: 1 | -1): Promise<BumpResult> {
  if (!validNumber(number)) return { ok: false, message: ROOM_MESSAGES.meetingNotFound };
  if (typeof rowKey !== "string" || !ROW_KEY.test(rowKey) || !isFillerWord(word) || (delta !== 1 && delta !== -1)) return { ok: false, message: DAY_MESSAGES.entryNotFound };
  const d = await doors();
  if (typeof d === "string") return { ok: false, message: d };
  try {
    return { ok: true, counts: await d.ahBump(number, rowKey, word, delta) };
  } catch (e) {
    return { ok: false, message: dayErrorMessage(e) };
  }
}

export async function ahAddAction(number: number, _prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const name = rowName(fd);
  if (!name || [...name].length > NAME_MAX) return failed(DAY_MESSAGES.rowName, { name: DAY_MESSAGES.rowName });
  return run(
    number,
    async (d) => {
      await d.ahAdd(number, name);
      return `Added ${name}.`;
    },
    "name",
  );
}

export async function ahRemoveAction(number: number, _prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const id = text(fd, "entry_id");
  if (!UUID.test(id)) return failed(DAY_MESSAGES.entryNotFound);
  return run(number, async (d) => {
    await d.ahRemove(id);
    return "Row removed.";
  });
}
