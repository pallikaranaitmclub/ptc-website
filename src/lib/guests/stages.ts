/**
 * The guest stages on the admin screens (spec "Guest invites and follow-up",
 * pick 4): Registered, Came, Came again, Joined. Pure helpers for the guest
 * list (filter, default dates) and the Dashboard count of this month's guests.
 */
import { formatCalendarDate } from "@/lib/datetime";
import { indiaDate } from "@/lib/forms/visit-dates";
import { GUEST_STAGES, type GuestStage } from "./planner";

export const GUEST_STAGE_LABELS: Record<GuestStage, string> = {
  registered: "Registered",
  came: "Came",
  came_again: "Came again",
  joined: "Joined",
};

export type GuestMonthCounts = Record<GuestStage, number> & { month: string; total: number };

/** Guests whose visit date falls in the current India month, by stage. */
export function guestsThisMonth(guests: readonly { visitDate: string; stage: GuestStage }[], now: Date): GuestMonthCounts {
  const today = indiaDate(now);
  const prefix = today.slice(0, 7);
  const counts: GuestMonthCounts = { month: formatCalendarDate(`${prefix}-01`, "monthYear"), total: 0, registered: 0, came: 0, came_again: 0, joined: 0 };
  for (const g of guests) {
    if (!g.visitDate.startsWith(prefix)) continue;
    counts.total += 1;
    counts[g.stage] += 1;
  }
  return counts;
}

/** ?stage= on the guest list: one of the four stages, or null for all. */
export function parseStageFilter(value: string | string[] | undefined): GuestStage | null {
  return typeof value === "string" && (GUEST_STAGES as readonly string[]).includes(value) ? (value as GuestStage) : null;
}

type StageDates = { visitDate: string; cameOn: string | null; cameAgainOn: string | null; joinedOn: string | null };

/** The date a stage button starts with: the saved one, else the visit date for Came, else today (never before the visit). */
export function stageDefaultDate(stage: Exclude<GuestStage, "registered">, g: StageDates, now: Date): string {
  const saved = { came: g.cameOn, came_again: g.cameAgainOn, joined: g.joinedOn }[stage];
  if (saved) return saved;
  if (stage === "came") return g.visitDate;
  const today = indiaDate(now);
  return today < g.visitDate ? g.visitDate : today;
}
