/**
 * The weekly announcement cycle (spec "Weekly announcement cycle",
 * migration 20261219090000_weekly_emails.sql): which meetings, which
 * messages today, and who gets them. Pure functions; "now" is passed in.
 *
 * Every published meeting booked on the website that starts within 7 days
 * (a special meeting midweek and Sunday's meeting are both planned; a
 * member may get two emails on one day). Days count in India dates before
 * the meeting's India date:
 *   6 (and 5): Roles open, to every member with an email;
 *   4 (and 3): Still open, to members with no role in the meeting, and not
 *              at all when no main role is open;
 *   2:         Add your speech details, to role holders whose details are
 *              missing (a speech without a title, Toastmaster of the Day
 *              without a theme, Grammarian without a word of the day);
 *   1 (and the day itself, until the start): the final agenda, to every
 *              member with an email.
 * The second day of each window catches a run that was missed. A send that
 * failed (or a row left "sending" for more than 15 minutes by a run that was
 * stopped) is retried by later runs while its message still matters: Roles
 * open and Still open until the details day, the details and the final
 * agenda until the meeting starts, and only to people the message would
 * still go to. The send log makes sure nobody gets a sent message twice.
 */
import { classifyRole } from "@/lib/roles/roles";
import { slotKind, type RoleDetails } from "@/lib/roles/site-booking";
import type { AgendaPlan } from "@/lib/roles/agenda";
import { indiaDate } from "@/lib/forms/visit-dates";

export type WeeklyMessage = "roles_open" | "still_open" | "details" | "final_agenda";
export const WEEKLY_MESSAGES: readonly WeeklyMessage[] = ["roles_open", "still_open", "details", "final_agenda"];

export type WeeklyMeeting = {
  id: string;
  number: number;
  title: string;
  theme: string | null;
  /** ISO UTC */
  startsAt: string;
  endsAt: string | null;
  status: "draft" | "published";
  roleBooking: "t360" | "site";
  venueOverride: string | null;
  agendaPlan: AgendaPlan | null;
};

/** A slot of the meeting. holderName: the member's full name (members-only email), "Guest" for a guest, null when open. */
export type WeeklySlot = {
  id: string;
  meetingId: string;
  roleName: string;
  personId: string | null;
  holderName: string | null;
  guest: boolean;
  details: RoleDetails;
};

export type WeeklyPerson = {
  id: string;
  fullName: string;
  email: string | null;
  kind: "member" | "alumni" | "guest_of_honour";
  weeklyEmails: boolean;
  /** The stop-link token; null in previews. */
  token: string | null;
};

/** updatedAt: ISO UTC, when the row was claimed or marked. */
export type WeeklyLogRow = { meetingId: string; message: WeeklyMessage; personId: string; status: "sending" | "sent" | "failed"; updatedAt?: string };

export type WeeklyInput = {
  now: Date;
  meetings: readonly WeeklyMeeting[];
  slots: readonly WeeklySlot[];
  people: readonly WeeklyPerson[];
  log: readonly WeeklyLogRow[];
};

export type DueEmail = { message: WeeklyMessage; personId: string };

/** One message of one meeting in a run: today's window message (retry false), or a retry of an earlier one. */
export type WeeklyPlanItem = {
  meeting: WeeklyMeeting;
  message: WeeklyMessage;
  retry: boolean;
  due: DueEmail[];
  /** Why today's message goes to nobody on purpose. */
  skipped?: "no_open_main_role";
};

/** Meetings earliest first; for each, today's window message (when there is one), then retries of earlier messages that have someone due. */
export type WeeklyPlan = { items: WeeklyPlanItem[] };

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

/** The first day before the meeting (India dates) each message is sent, and the last. */
export const MESSAGE_DAYS: Record<WeeklyMessage, { first: number; last: number }> = {
  roles_open: { first: 6, last: 5 },
  still_open: { first: 4, last: 3 },
  details: { first: 2, last: 2 },
  final_agenda: { first: 1, last: 0 },
};

/** The last day before the meeting a failed send of each message is still retried (always only before the start). */
export const RETRY_UNTIL: Record<WeeklyMessage, number> = { roles_open: 2, still_open: 2, details: 0, final_agenda: 0 };

/** A row left "sending" this long was stopped half way (the route may run 60 seconds): it counts as failed. */
export const STALE_SENDING_MS = 15 * 60 * 1000;

/** Failed, or "sending" for longer than STALE_SENDING_MS (no updatedAt: not stale). */
export function isRetryable(row: Pick<WeeklyLogRow, "status" | "updatedAt">, now: Date): boolean {
  if (row.status === "failed") return true;
  return row.status === "sending" && row.updatedAt !== undefined && now.getTime() - Date.parse(row.updatedAt) > STALE_SENDING_MS;
}

/** Every published website meeting that has not started and starts within 7 days, earliest first. */
export function weeklyMeetings(now: Date, meetings: readonly WeeklyMeeting[]): WeeklyMeeting[] {
  const t = now.getTime();
  return meetings
    .filter((m) => m.status === "published" && m.roleBooking === "site")
    .filter((m) => Date.parse(m.startsAt) > t && Date.parse(m.startsAt) - t <= WEEK_MS)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.number - b.number);
}

/** Whole India days from now's date to the meeting's date. */
export function daysBefore(now: Date, startsAt: string): number {
  return Math.round((Date.parse(indiaDate(new Date(startsAt))) - Date.parse(indiaDate(now))) / DAY_MS);
}

/** The message whose window today is in, or null. */
export function windowMessage(now: Date, meeting: Pick<WeeklyMeeting, "startsAt">): WeeklyMessage | null {
  if (now.getTime() >= Date.parse(meeting.startsAt)) return null;
  const d = daysBefore(now, meeting.startsAt);
  return WEEKLY_MESSAGES.find((m) => d <= MESSAGE_DAYS[m].first && d >= MESSAGE_DAYS[m].last) ?? null;
}

/** A member with an email who has not turned the emails off. Guests are never emailed here. */
export function isRecipient(p: WeeklyPerson): boolean {
  return p.kind === "member" && p.weeklyEmails && (p.email ?? "").trim() !== "";
}

/** What a held slot still lacks for the agenda, in words, or null when nothing is missing. */
export function missingDetails(slot: Pick<WeeklySlot, "roleName" | "details">): string | null {
  const kind = slotKind(slot.roleName);
  if (kind === "speech" && !slot.details.speechTitle) return "speech title";
  if (kind === "tmod" && !slot.details.theme) return "theme";
  if (kind === "grammarian" && !slot.details.word) return "word of the day";
  return null;
}

const isOpen = (s: WeeklySlot) => s.personId === null && !s.guest;

/** The open main roles of the meeting (Still open lists these). */
export function openMainSlots(slots: readonly WeeklySlot[]): WeeklySlot[] {
  return slots.filter((s) => isOpen(s) && classifyRole(s.roleName).main);
}

/** Who a message goes to (before the send log): people in their order. */
export function recipients(message: WeeklyMessage, slots: readonly WeeklySlot[], people: readonly WeeklyPerson[]): WeeklyPerson[] {
  const members = people.filter(isRecipient);
  switch (message) {
    case "roles_open":
    case "final_agenda":
      return members;
    case "still_open": {
      if (openMainSlots(slots).length === 0) return [];
      const holders = new Set(slots.map((s) => s.personId).filter((id): id is string => id !== null));
      return members.filter((p) => !holders.has(p.id));
    }
    case "details": {
      const missing = new Set(slots.filter((s) => s.personId !== null && missingDetails(s) !== null).map((s) => s.personId));
      return members.filter((p) => missing.has(p.id));
    }
  }
}

/** One meeting's items: today's window message to each recipient not already sent (or being sent), then retries of earlier messages. */
function planMeeting(input: WeeklyInput, meeting: WeeklyMeeting): WeeklyPlanItem[] {
  const now = input.now;
  const slots = input.slots.filter((s) => s.meetingId === meeting.id);
  const log = input.log.filter((l) => l.meetingId === meeting.id);
  const rowOf = (message: WeeklyMessage, personId: string) => log.find((l) => l.message === message && l.personId === personId);
  const d = daysBefore(now, meeting.startsAt);
  const items: WeeklyPlanItem[] = [];

  const message = windowMessage(now, meeting);
  if (message) {
    if (message === "still_open" && openMainSlots(slots).length === 0) {
      items.push({ meeting, message, retry: false, due: [], skipped: "no_open_main_role" });
    } else {
      const due = recipients(message, slots, input.people)
        .filter((p) => {
          const row = rowOf(message, p.id);
          return !row || isRetryable(row, now);
        })
        .map((p) => ({ message, personId: p.id }));
      items.push({ meeting, message, retry: false, due });
    }
  }

  for (const earlier of WEEKLY_MESSAGES) {
    if (MESSAGE_DAYS[earlier].last <= d || d < RETRY_UNTIL[earlier]) continue; // its window is not over, or it no longer matters
    const due = recipients(earlier, slots, input.people)
      .filter((p) => {
        const row = rowOf(earlier, p.id);
        return row !== undefined && isRetryable(row, now);
      })
      .map((p) => ({ message: earlier, personId: p.id }));
    if (due.length > 0) items.push({ meeting, message: earlier, retry: true, due });
  }
  return items;
}

/** Today's emails, for every website meeting in the next 7 days. */
export function planWeekly(input: WeeklyInput): WeeklyPlan {
  return { items: weeklyMeetings(input.now, input.meetings).flatMap((m) => planMeeting(input, m)) };
}
