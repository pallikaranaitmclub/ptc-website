/**
 * The words of the weekly announcement cycle: the four emails (plain text,
 * one per member) and the same four as WhatsApp texts for the admin panel.
 * Pure functions. Names: the emails go to members only, so the final agenda
 * has members' full names; a guest typed by an admin is always "Guest".
 * Every email ends with the member's own one-click stop link.
 */
import { formatInIndia } from "@/lib/datetime";
import { agendaShareText, buildAgenda, agendaTimeText, type AgendaSlot, type TemplateKey } from "@/lib/roles/agenda";
import { cleanRoleText, groupBoard, type BoardRole } from "@/lib/roles/roles";
import { slotNameKey } from "@/lib/roles/site-booking";
import { daysBefore, missingDetails, openMainSlots, type WeeklyMeeting, type WeeklyMessage, type WeeklyPerson, type WeeklySlot } from "./planner";

export type WeeklyContext = {
  meeting: WeeklyMeeting;
  /** The meeting's slots. */
  slots: readonly WeeklySlot[];
  /** The venue line: the meeting's own venue, else the club's venue and address. */
  venue: string;
  /** The site's origin, no trailing slash. */
  siteUrl: string;
  /** When the email goes (the final agenda says "tomorrow" or "today"); previews leave it out and read as the day before. */
  now?: Date;
};

export type WeeklyEmail = { subject: string; text: string };

export const MESSAGE_LABELS: Record<WeeklyMessage, string> = {
  roles_open: "Roles open",
  still_open: "Still open",
  details: "Add your speech details",
  final_agenda: "Final agenda",
};

export const stopUrl = (siteUrl: string, token: string) => `${siteUrl}/emails/stop/${token}`;
const meetingUrl = (ctx: WeeklyContext) => `${ctx.siteUrl}/meetings/${ctx.meeting.number}`;
const agendaUrl = (ctx: WeeklyContext) => `${meetingUrl(ctx)}/agenda`;

/** One line of text: control and format characters dropped, whitespace collapsed. */
const oneLine = (text: string) => cleanRoleText(text);

const when = (m: WeeklyMeeting) => `${formatInIndia(m.startsAt, "date")}, ${formatInIndia(m.startsAt, "time")} (India time)`;

const asBoard = (slots: readonly WeeklySlot[]): BoardRole[] =>
  slots.map((s) => ({ role_name: s.roleName, status: s.personId !== null || s.guest ? "booked" : "open", display_name: null }));

/** The open main roles by board group: "Key roles\n- Toastmaster of the Day ...". */
function openRoleLines(slots: readonly WeeklySlot[]): string[] {
  const groups = groupBoard(asBoard(openMainSlots(slots)));
  if (groups.length === 0) return ["All main roles are booked."];
  return groups.flatMap((g, i) => [...(i > 0 ? [""] : []), g.label, ...g.roles.map((r) => `- ${r.role_name}`)]);
}

/** Which agenda segments a role acts in, first one first. */
const ROLE_SEGMENTS: readonly [RegExp, TemplateKey[]][] = [
  [/^(toastmaster of the day|tmod)$/, ["tmod_opening", "tmod_closing"]],
  [/^(general evaluator|ge)$/, ["ge_opening", "ge_feedback"]],
  [/^(table topics? master|ttm)$/, ["table_topics"]],
  [/^table topics? speaker( \d{1,2})?$/, ["table_topics"]],
  [/^presiding officer$/, ["presiding_address", "awards"]],
  [/^(sergeant at arms|saa)$/, ["call_to_order"]],
  [/^timer$/, ["tag_team", "timer_report"]],
  [/^ah[ -]?counter$/, ["tag_team", "ah_counter_report"]],
  [/^grammarian$/, ["tag_team", "grammarian_report"]],
  [/^(prepared speaker|ice ?breaker( speech)?)( \d{1,2})?$/, ["prepared_speeches"]],
  [/^(speech )?evaluator( \d{1,2})?$/, ["evaluations"]],
  [/^(educational speaker|keynote speakers?)( \d{1,2})?$/, ["educational"]],
];

function agendaSlots(slots: readonly WeeklySlot[]): AgendaSlot[] {
  return slots.map((s) => ({
    id: s.id,
    roleName: s.roleName,
    booked: s.personId !== null || s.guest,
    name: s.guest ? "Guest" : s.holderName === null ? null : oneLine(s.holderName),
    details: s.details,
  }));
}

const agendaOf = (ctx: WeeklyContext) => buildAgenda({ startsAt: ctx.meeting.startsAt, theme: ctx.meeting.theme, slots: agendaSlots(ctx.slots), plan: ctx.meeting.agendaPlan });

/** "Your role: Timer, 4:35 PM to 4:40 PM" for each slot the person holds (the first segment the role acts in). */
export function personalLines(ctx: WeeklyContext, personId: string): string[] {
  const items = agendaOf(ctx).items;
  return ctx.slots
    .filter((s) => s.personId === personId)
    .map((s) => {
      const keys = ROLE_SEGMENTS.find(([re]) => re.test(slotNameKey(s.roleName)))?.[1] ?? [];
      const item = keys.map((k) => items.find((i) => i.key === k)).find((i) => i !== undefined);
      return `Your role: ${oneLine(s.roleName)}${item ? `, ${agendaTimeText(item)}` : ""}`;
    });
}

function footer(ctx: WeeklyContext, token: string | null): string[] {
  return [
    "",
    "--",
    "You get these emails as a member of Pallikaranai Toastmasters Club.",
    `Stop these emails: ${token ? stopUrl(ctx.siteUrl, token) : "(each member's own link)"}`,
  ];
}

/** The email one member gets. */
export function weeklyEmail(message: WeeklyMessage, ctx: WeeklyContext, person: Pick<WeeklyPerson, "id" | "fullName" | "token">): WeeklyEmail {
  const m = ctx.meeting;
  const hello = `Hello ${oneLine(person.fullName)},`;
  const head = [`When: ${when(m)}`, `Where: ${oneLine(m.venueOverride ?? ctx.venue)}`, ...(m.theme ? [`Theme: ${oneLine(m.theme)}`] : [])];
  let subject: string;
  let body: string[];
  switch (message) {
    case "roles_open":
      subject = `Roles open for Meeting #${m.number}`;
      body = [hello, "", `Roles are open for Meeting #${m.number}.`, "", ...head, "", "Open roles:", "", ...openRoleLines(ctx.slots), "", `Book a role: ${meetingUrl(ctx)}`];
      break;
    case "still_open":
      subject = `Still open for Meeting #${m.number}`;
      body = [hello, "", `These roles are still open for Meeting #${m.number} (${when(m)}):`, "", ...openRoleLines(ctx.slots), "", `Book a role: ${meetingUrl(ctx)}`];
      break;
    case "details": {
      subject = `Add your speech details for Meeting #${m.number}`;
      const lines = ctx.slots
        .filter((s) => s.personId === person.id)
        .flatMap((s) => {
          const missing = missingDetails(s);
          return missing ? [`${oneLine(s.roleName)}: please add your ${missing}.`] : [];
        });
      body = [
        hello,
        "",
        `Thank you for taking a role at Meeting #${m.number} (${when(m)}). The agenda still needs your details:`,
        "",
        ...lines,
        "",
        `Sign in and add them on the meeting page: ${meetingUrl(ctx)}`,
      ];
      break;
    }
    case "final_agenda": {
      subject = `Agenda for Meeting #${m.number}`;
      const mine = personalLines(ctx, person.id);
      const agenda = agendaShareText({ meetingNumber: m.number, startsAt: m.startsAt, theme: m.theme, agenda: agendaOf(ctx), pageUrl: agendaUrl(ctx), format: "email" });
      const d = ctx.now ? daysBefore(ctx.now, m.startsAt) : 1;
      const day = d <= 0 ? "today" : d === 1 ? "tomorrow" : `on ${formatInIndia(m.startsAt, "date")}`;
      body = [hello, "", `See you ${day} at Meeting #${m.number}. Where: ${oneLine(m.venueOverride ?? ctx.venue)}`, ...(mine.length > 0 ? ["", ...mine] : []), "", agenda];
      break;
    }
  }
  return { subject, text: [...body, ...footer(ctx, person.token)].join("\n") };
}

/** The same message as a WhatsApp text for the club group (copied by an admin). */
export function whatsappText(message: WeeklyMessage, ctx: WeeklyContext): string {
  const m = ctx.meeting;
  switch (message) {
    case "roles_open":
    case "still_open": {
      const open = openMainSlots(ctx.slots);
      if (open.length === 0) return [`*All main roles are booked for Meeting #${m.number}*`, when(m), "", `See the meeting: ${meetingUrl(ctx)}`].join("\n");
      const title = message === "roles_open" ? `*Roles open for Meeting #${m.number}*` : `*Still open for Meeting #${m.number}*`;
      const lines = groupBoard(asBoard(open)).flatMap((g) => [`*${g.label}*`, ...g.roles.map((r) => `- ${r.role_name}`), ""]);
      return [title, when(m), ...(message === "roles_open" ? [`Where: ${oneLine(m.venueOverride ?? ctx.venue)}`] : []), "", ...lines, `Book on the club website: ${meetingUrl(ctx)}`].join("\n");
    }
    case "details": {
      const missing = ctx.slots.flatMap((s) => {
        const what = s.personId !== null ? missingDetails(s) : null;
        return what ? [`- ${oneLine(s.roleName)} (${what})`] : [];
      });
      if (missing.length === 0) return [`*Meeting #${m.number}: every speech detail is in. Thank you!*`, `See the agenda: ${agendaUrl(ctx)}`].join("\n");
      return [`*Meeting #${m.number}: please add your details*`, when(m), "", ...missing, "", `Sign in and add them on the meeting page: ${meetingUrl(ctx)}`].join("\n");
    }
    case "final_agenda":
      return agendaShareText({ meetingNumber: m.number, startsAt: m.startsAt, theme: m.theme, agenda: agendaOf(ctx), pageUrl: agendaUrl(ctx), format: "whatsapp" });
  }
}
