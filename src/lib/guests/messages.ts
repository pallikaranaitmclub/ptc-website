/**
 * The words of the guest follow-up (spec "Guest invites and follow-up"):
 * the four emails (plain text, each with the guest's own stop link) and the
 * same four as WhatsApp texts behind the admin's one-tap buttons. Pure
 * functions. A WhatsApp button is a plain wa.me link: the admin's phone
 * sends it, the server sends nothing.
 */
import { formatCalendarDate } from "@/lib/datetime";
import { firstName } from "@/lib/forms/fields";
import { indiaDate, upcomingSundays } from "@/lib/forms/visit-dates";
import { cleanRoleText } from "@/lib/roles/roles";
import { daysBetween, type GuestMessage } from "./planner";

export type GuestContext = {
  /** The site's origin, no trailing slash. */
  siteUrl: string;
  club: {
    name: string;
    startTime: string;
    endTime: string;
    arriveBy: string;
    venueName: string;
    address: string;
    /** Directions in Google Maps (site settings venue). */
    mapUrl: string;
    /** Who guests message on WhatsApp (site settings contact). */
    contactName: string;
    whatsappDigits: string;
  };
  /** When the email goes ("tomorrow", the next Sunday); previews leave it out. */
  now?: Date;
};

export type GuestEmail = { subject: string; text: string };

export const GUEST_MESSAGE_LABELS: Record<GuestMessage, string> = {
  welcome: "Welcome",
  reminder: "Reminder",
  thank_you: "Thank you",
  come_again: "Come again",
};

/** What a first visit is like (as the Visit page says). */
export const VISIT_EXPECTATIONS = [
  "Your first two visits are free.",
  "You can just watch and see how a meeting works.",
  "You will hear prepared speeches, friendly feedback and short impromptu talks (Table Topics). Joining in is your choice.",
] as const;

type Guest = {
  fullName: string;
  visitDate: string;
  token: string | null;
  /** The meeting's "Rate the meeting" link (/m/<code>?tab=rate), for the thank-you; missing when there is none. */
  rateUrl?: string | null;
};

export const guestStopUrl = (siteUrl: string, token: string) => `${siteUrl}/emails/guest-stop/${token}`;

const oneLine = (text: string) => cleanRoleText(text);
const hello = (g: Guest) => `Hello ${oneLine(firstName(oneLine(g.fullName))) || "there"},`;
const hi = (g: Guest) => `Hi ${oneLine(firstName(oneLine(g.fullName))) || "there"},`;

const whenLine = (ctx: GuestContext, ymd: string) =>
  `When: ${formatCalendarDate(ymd)}, ${ctx.club.startTime} to ${ctx.club.endTime} (India time). Please arrive by ${ctx.club.arriveBy}.`;
const whereLine = (ctx: GuestContext) => `Where: ${oneLine(ctx.club.venueName)}, ${oneLine(ctx.club.address)}`;

/** "tomorrow" when the visit is the next India day, "today" on the day, else null. */
function relativeDay(ctx: GuestContext, ymd: string): "today" | "tomorrow" | null {
  if (!ctx.now) return null;
  const d = daysBetween(indiaDate(ctx.now), ymd);
  return d === 0 ? "today" : d === 1 ? "tomorrow" : null;
}

/**
 * The next Sunday meeting after the email goes: the nudge goes Thursday to
 * Saturday, so it is "this Sunday" (a preview: the Sunday a week after the visit).
 */
function nextSunday(ctx: GuestContext, visitDate: string): string {
  if (ctx.now) return upcomingSundays(ctx.now, ctx.club.startTime, 1)[0];
  return new Date(Date.parse(`${visitDate}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
}

/** A WhatsApp message to the club's contact saying the guest would like to join. */
export const joinUrl = (ctx: GuestContext) =>
  `https://wa.me/${ctx.club.whatsappDigits}?text=${encodeURIComponent(`Hi, I would like to join ${ctx.club.name}.`)}`;

function footer(ctx: GuestContext, token: string | null): string[] {
  return [
    "",
    "--",
    `You get this email because you registered to visit ${ctx.club.name}.`,
    `Stop these emails: ${token ? guestStopUrl(ctx.siteUrl, token) : "(each guest's own link)"}`,
  ];
}

/** The email one guest gets. */
export function guestEmail(message: GuestMessage, ctx: GuestContext, guest: Guest): GuestEmail {
  const club = ctx.club.name;
  let subject: string;
  let body: string[];
  switch (message) {
    case "welcome": {
      const day = relativeDay(ctx, guest.visitDate);
      subject = day ? `See you ${day} at ${club}` : `See you on ${formatCalendarDate(guest.visitDate)}`;
      body = [
        hello(guest),
        "",
        `Thank you for registering to visit ${club} as a guest. We look forward to meeting you.`,
        "",
        whenLine(ctx, guest.visitDate),
        whereLine(ctx),
        `Map: ${ctx.club.mapUrl}`,
        "",
        "What to expect:",
        ...VISIT_EXPECTATIONS.map((e) => `- ${e}`),
        "",
        `Questions? Message ${ctx.club.contactName} on WhatsApp: https://wa.me/${ctx.club.whatsappDigits}`,
      ];
      break;
    }
    case "reminder": {
      const day = relativeDay(ctx, guest.visitDate) ?? "tomorrow";
      subject = `See you ${day} at ${club}`;
      body = [hello(guest), "", `A short reminder: we look forward to seeing you ${day}.`, "", whenLine(ctx, guest.visitDate), whereLine(ctx), `Map: ${ctx.club.mapUrl}`];
      break;
    }
    case "thank_you":
      subject = `Thank you for coming to ${club}`;
      body = [
        hello(guest),
        "",
        `Thank you for visiting ${club}. We hope you enjoyed the meeting.`,
        "",
        "Members grow as speakers and leaders one meeting at a time. We would love you to be one of them.",
        `Join the club: ${joinUrl(ctx)}`,
        "",
        `You are welcome again any Sunday, ${ctx.club.startTime} to ${ctx.club.endTime}.`,
        ...(guest.rateUrl ? ["", `Tell us how it went: ${guest.rateUrl}`] : []),
      ];
      break;
    case "come_again": {
      const next = nextSunday(ctx, guest.visitDate);
      const thisSunday = `this Sunday, ${formatCalendarDate(next, "dayMonthYear")}`;
      subject = `Come again ${thisSunday}`;
      body = [
        hello(guest),
        "",
        `It was good to have you at ${club}.`,
        `Come again ${thisSunday}: your second visit is free too.`,
        "",
        whenLine(ctx, next),
        whereLine(ctx),
        `Map: ${ctx.club.mapUrl}`,
        "",
        `Ready to join? ${joinUrl(ctx)}`,
      ];
      break;
    }
  }
  return { subject, text: [...body, ...footer(ctx, guest.token)].join("\n") };
}

/** The same message as a WhatsApp text the admin sends from their own phone. */
export function guestWhatsappText(message: GuestMessage, ctx: GuestContext, guest: Guest): string {
  const club = ctx.club.name;
  const date = formatCalendarDate(guest.visitDate);
  const time = `${ctx.club.startTime} to ${ctx.club.endTime} (India time)`;
  const where = `${oneLine(ctx.club.venueName)}, ${oneLine(ctx.club.address)}`;
  switch (message) {
    case "welcome":
      return [
        hi(guest),
        `Thank you for registering to visit ${club} on ${date}, ${time}. Please arrive by ${ctx.club.arriveBy}.`,
        `Venue: ${where}`,
        `Map: ${ctx.club.mapUrl}`,
        "Your first two visits are free. You can just watch and see how a meeting works.",
      ].join("\n");
    case "reminder":
      return [hi(guest), `See you tomorrow at ${club}, ${time}. Please arrive by ${ctx.club.arriveBy}.`, `Venue: ${where}`, `Map: ${ctx.club.mapUrl}`].join("\n");
    case "thank_you":
      return [
        hi(guest),
        `Thank you for coming to ${club}. We hope you enjoyed the meeting.`,
        "Would you like to join the club? Reply here and I will help you.",
        ...(guest.rateUrl ? [`Tell us how it went: ${guest.rateUrl}`] : []),
      ].join("\n");
    case "come_again": {
      const next = formatCalendarDate(nextSunday(ctx, guest.visitDate), "dayMonthYear");
      return [hi(guest), `It was good to have you at ${club}. Come again this Sunday, ${next}, ${time}. Your second visit is free too.`, `Map: ${ctx.club.mapUrl}`].join("\n");
    }
  }
}

/** A phone number as wa.me wants it: digits with the country code; 91 added to a 10-digit Indian number. null when unusable. */
export function waDigits(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (/^0?[6-9]\d{9}$/.test(digits)) return `91${digits.slice(-10)}`;
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

/** https://wa.me/<digits>?text=<text> (https://faq.whatsapp.com/5913398998672934), or null for an unusable number. */
export function guestWhatsappUrl(phone: string, text: string): string | null {
  const digits = waDigits(phone);
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : null;
}
