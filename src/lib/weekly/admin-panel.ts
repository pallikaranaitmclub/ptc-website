/**
 * The admin "This week" panel: the next published meeting booked on the
 * website (also when it is more than 7 days away, so ExCom can check the
 * texts early), its four messages as WhatsApp texts and email previews, how
 * many members each would go to, and the newest job run. Read through the
 * admin's own session (RLS); previews carry no one's stop link.
 */
import { formatInIndia } from "@/lib/datetime";
import type { AdminData, AdminRoleSlot, Meeting, Person, WeeklyStatus } from "@/lib/admin/types";
import { weeklyEmail, whatsappText, MESSAGE_LABELS, type WeeklyContext, type WeeklyEmail } from "./messages";
import { MESSAGE_DAYS, WEEKLY_MESSAGES, recipients, windowMessage, type WeeklyMeeting, type WeeklyMessage, type WeeklyPerson, type WeeklySlot } from "./planner";

const DAY_MS = 24 * 60 * 60 * 1000;
/** How many upcoming published meetings are checked for website booking. */
const LOOK_AHEAD = 8;

export type WeeklyPanelMessage = {
  message: WeeklyMessage;
  label: string;
  /** India date of the first send day, e.g. "28 Dec 2026". */
  sendsOn: string;
  /** Members it would go to today (before the send log). */
  recipients: number;
  whatsapp: string;
  /** The email as the first recipient would get it (a generic member when nobody would). */
  email: WeeklyEmail;
};

export type WeeklyPanel = {
  enabled: boolean;
  meeting: WeeklyMeeting | null;
  /** The message whose send window today is in, or null. */
  today: WeeklyMessage | null;
  lastRun: WeeklyStatus["lastRun"];
  counts: WeeklyStatus["counts"];
  messages: WeeklyPanelMessage[];
  /** The email one person would get (the admin's test send). */
  previewFor(message: WeeklyMessage, person: { id: string; fullName: string }): WeeklyEmail;
};

export type WeeklyPanelOptions = { now: Date; venue: string; siteUrl: string };

const toSlot = (s: AdminRoleSlot): WeeklySlot => ({
  id: s.id,
  meetingId: s.meetingId,
  roleName: s.roleName,
  personId: s.personId,
  holderName: s.personId ? s.personName : s.guestName ? "Guest" : null,
  guest: s.personId === null && s.guestName !== null,
  details: s.details,
});

const toPerson = (p: Person, off: Set<string>): WeeklyPerson => ({
  id: p.id,
  fullName: p.fullName,
  email: p.email,
  kind: p.kind === "member" || p.kind === "alumni" || p.kind === "guest_of_honour" ? p.kind : "member",
  weeklyEmails: !off.has(p.id),
  token: null,
});

/** The next published meeting booked on the website that has not started, with its slots. */
async function nextSiteMeeting(data: AdminData, now: Date): Promise<{ meeting: WeeklyMeeting; slots: WeeklySlot[] } | null> {
  const upcoming = (await data.listMeetings())
    .filter((m: Meeting) => m.status === "published" && Date.parse(m.startsAt) > now.getTime())
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.number - b.number)
    .slice(0, LOOK_AHEAD);
  for (const m of upcoming) {
    const { roleBooking, slots } = await data.roleSlots(m.id);
    if (roleBooking !== "site") continue;
    const agendaPlan = await data.getAgendaPlan(m.id);
    return {
      meeting: { id: m.id, number: m.number, title: m.title, theme: m.theme, startsAt: m.startsAt, endsAt: m.endsAt, status: "published", roleBooking, venueOverride: m.venueOverride, agendaPlan },
      slots: slots.map(toSlot),
    };
  }
  return null;
}

export async function loadWeeklyPanel(data: AdminData, opts: WeeklyPanelOptions): Promise<WeeklyPanel> {
  const [settings, next] = await Promise.all([data.listSettings(), nextSiteMeeting(data, opts.now)]);
  const status = await data.weeklyStatus(next?.meeting.id ?? null, opts.now);
  const enabled = settings.find((s) => s.key === "weekly.emails_on")?.value === true;
  const base = { enabled, lastRun: status.lastRun, counts: status.counts };
  if (!next) {
    return {
      ...base,
      meeting: null,
      today: null,
      messages: [],
      previewFor: () => {
        throw new Error("no meeting");
      },
    };
  }
  const off = new Set(status.emailsOff);
  const people = (await data.listPeople()).map((p) => toPerson(p, off));
  const ctx: WeeklyContext = { meeting: next.meeting, slots: next.slots, venue: opts.venue, siteUrl: opts.siteUrl };
  const previewFor = (message: WeeklyMessage, person: { id: string; fullName: string }) => weeklyEmail(message, ctx, { ...person, token: null });
  const messages = WEEKLY_MESSAGES.map((message): WeeklyPanelMessage => {
    const to = recipients(message, next.slots, people);
    const sample = to[0] ?? { id: "preview", fullName: "Member" };
    return {
      message,
      label: MESSAGE_LABELS[message],
      sendsOn: formatInIndia(new Date(Date.parse(next.meeting.startsAt) - MESSAGE_DAYS[message].first * DAY_MS).toISOString(), "shortDate"),
      recipients: to.length,
      whatsapp: whatsappText(message, ctx),
      email: previewFor(message, sample),
    };
  });
  return { ...base, meeting: next.meeting, today: windowMessage(opts.now, next.meeting), messages, previewFor };
}
