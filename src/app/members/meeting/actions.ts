"use server";

import { revalidatePath } from "next/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { ROOM_MESSAGES } from "@/lib/feedback/messages";
import { isRoomError } from "@/lib/feedback/types";
import { GRAMMAR_LIMITS } from "@/lib/meeting-day/grammar";
import { MAX_DURATION_SECONDS, MAX_LIMIT_SECONDS } from "@/lib/meeting-day/logic";
import { DAY_MESSAGES, dayErrorMessage } from "@/lib/meeting-day/messages";
import { daySession } from "@/lib/meeting-day/runtime";
import { isFillerWord, isTimerKind, type DaySessionDoors, type FillerCounts, type FillerWord } from "@/lib/meeting-day/types";

/**
 * The attendance panel (host screen and admin meeting page) and the Timer's,
 * Ah-Counter's and Grammarian's screens. The database decides who may: the meeting's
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
  revalidatePath(`/members/meeting/${number}/grammarian`);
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

// Grammarian ------------------------------------------------------------------------------

const chars = (v: string) => [...v].length;
const optional = (v: string) => (v.trim() === "" ? null : v);

/** Saves the word of the day, its meaning and an example sentence. */
export async function grammarWordSaveAction(number: number, _prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const word = text(fd, "word").replace(/\s+/g, " ").trim();
  const meaning = text(fd, "meaning").replace(/\s+/g, " ").trim();
  const example = text(fd, "example").replace(/\s+/g, " ").trim();
  if (!word || chars(word) > GRAMMAR_LIMITS.word) return failed(DAY_MESSAGES.wordOfDay, { word: DAY_MESSAGES.wordOfDay });
  if (chars(meaning) > GRAMMAR_LIMITS.meaning) return failed(DAY_MESSAGES.meaning, { meaning: DAY_MESSAGES.meaning });
  if (chars(example) > GRAMMAR_LIMITS.example) return failed(DAY_MESSAGES.example, { example: DAY_MESSAGES.example });
  if (!validNumber(number)) return failed(ROOM_MESSAGES.meetingNotFound);
  const d = await doors();
  if (typeof d === "string") return failed(d);
  try {
    await d.grammarWordSave(number, { word, meaning: optional(meaning), example: optional(example) });
  } catch (e) {
    const message = dayErrorMessage(e);
    const field = isRoomError(e) && e.reason === "invalid_input" ? ({ word_of_day: "word", meaning: "meaning", example: "example" } as Record<string, string>)[e.detail ?? ""] : undefined;
    return field ? failed(message, { [field]: message }) : failed(message);
  }
  refresh(number);
  return done("Word of the day saved.");
}

export type GrammarBumpResult = { ok: true; wordUses: number } | { ok: false; message: string };

/** One tap: plus one (or minus one) to the times a speaker used the word. Called straight from the Grammarian's screen; no page refresh. */
export async function grammarBumpAction(number: number, rowKey: string, delta: 1 | -1): Promise<GrammarBumpResult> {
  if (!validNumber(number)) return { ok: false, message: ROOM_MESSAGES.meetingNotFound };
  if (typeof rowKey !== "string" || !ROW_KEY.test(rowKey) || (delta !== 1 && delta !== -1)) return { ok: false, message: DAY_MESSAGES.entryNotFound };
  const d = await doors();
  if (typeof d === "string") return { ok: false, message: d };
  try {
    return { ok: true, wordUses: await d.grammarBump(number, rowKey, delta) };
  } catch (e) {
    return { ok: false, message: dayErrorMessage(e) };
  }
}

/** Saves one speaker's two notes. Called straight from the Grammarian's screen. */
export async function grammarSaveAction(number: number, input: { rowKey: string; goodUse: string; toImprove: string }): Promise<SheetResult> {
  const { rowKey, goodUse, toImprove } = input;
  if (!validNumber(number)) return { ok: false, message: ROOM_MESSAGES.meetingNotFound };
  if (typeof rowKey !== "string" || !ROW_KEY.test(rowKey)) return { ok: false, message: DAY_MESSAGES.entryNotFound };
  if (typeof goodUse !== "string" || typeof toImprove !== "string" || chars(goodUse.trim()) > GRAMMAR_LIMITS.note || chars(toImprove.trim()) > GRAMMAR_LIMITS.note) {
    return { ok: false, message: DAY_MESSAGES.note };
  }
  const d = await doors();
  if (typeof d === "string") return { ok: false, message: d };
  try {
    await d.grammarSave(number, rowKey, { goodUse: optional(goodUse), toImprove: optional(toImprove) });
  } catch (e) {
    return { ok: false, message: dayErrorMessage(e) };
  }
  return { ok: true };
}

export async function grammarAddAction(number: number, _prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const name = rowName(fd);
  if (!name || [...name].length > NAME_MAX) return failed(DAY_MESSAGES.rowName, { name: DAY_MESSAGES.rowName });
  return run(
    number,
    async (d) => {
      await d.grammarAdd(number, name);
      return `Added ${name}.`;
    },
    "name",
  );
}

export async function grammarRemoveAction(number: number, _prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const id = text(fd, "entry_id");
  if (!UUID.test(id)) return failed(DAY_MESSAGES.entryNotFound);
  return run(number, async (d) => {
    await d.grammarRemove(id);
    return "Row removed.";
  });
}
