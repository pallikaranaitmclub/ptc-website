/** The words of the birthday alert (plain text, to one admin address) and of the WhatsApp texts. Pure functions. */
import { formatCalendarDate } from "@/lib/datetime";
import { cleanRoleText } from "@/lib/roles/roles";
import { KIND_LABELS, type SpecialDayEntry } from "./dates";

const CLUB = "Pallikaranai Toastmasters Club";

export function wishText(e: Pick<SpecialDayEntry, "name" | "kind">): string {
  const name = cleanRoleText(e.name);
  return e.kind === "birthday"
    ? `Happy birthday, ${name}! 🎂 Wishing you a wonderful year ahead. From all of us at ${CLUB}.`
    : `Happy wedding anniversary, ${name}! 💐 Wishing you both many more happy years together. From all of us at ${CLUB}.`;
}

/**
 * A WhatsApp chat with the person, the wish filled in; null without a usable phone. Ten digits are an Indian number.
 * On api.whatsapp.com because wa.me links break the emoji (see whatsappSendUrl in src/lib/links.ts).
 */
export function wishLink(e: Pick<SpecialDayEntry, "name" | "kind" | "phone">): string | null {
  const digits = (e.phone ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length < 10) return null;
  return `https://api.whatsapp.com/send?phone=${digits.length === 10 ? `91${digits}` : digits}&text=${encodeURIComponent(wishText(e))}`;
}

/** "14 March" of a YYYY-MM-DD date. */
export const dayOf = (ymd: string): string => formatCalendarDate(ymd, "dayMonthYear").replace(/ \d{4}$/, "");

export function alertEmail(a: { today: readonly SpecialDayEntry[]; upcoming: readonly SpecialDayEntry[]; siteUrl: string }): { subject: string; text: string } {
  const names = (kind: SpecialDayEntry["kind"]) => a.today.filter((e) => e.kind === kind).map((e) => cleanRoleText(e.name));
  const parts = [
    ...(names("birthday").length > 0 ? [`Birthday today: ${names("birthday").join(", ")}`] : []),
    ...(names("anniversary").length > 0 ? [`Anniversary today: ${names("anniversary").join(", ")}`] : []),
  ];
  const blocks = a.today.flatMap((e) => {
    const link = wishLink(e);
    return [`${KIND_LABELS[e.kind]}: ${cleanRoleText(e.name)}`, "Wish to copy:", wishText(e), ...(link ? [`Send it on WhatsApp: ${link}`] : ["No phone number on file."]), ""];
  });
  const next = a.upcoming.length > 0 ? ["In the next 7 days:", ...a.upcoming.map((e) => `- ${dayOf(e.date)}: ${cleanRoleText(e.name)} (${KIND_LABELS[e.kind].toLowerCase()})`), ""] : [];
  return {
    subject: parts.join(". "),
    text: [...blocks, ...next, "--", `All dates, and where this alert goes: ${a.siteUrl}/admin/birthdays`].join("\n"),
  };
}

/** The message ExCom pastes in the club group to collect the dates. */
export function askText(siteUrl: string): string {
  return [
    "*Let us celebrate you!* 🎂",
    "",
    "Please add your birthday and wedding anniversary to your profile on the club website. Day and month only, no year. Only you and the club admins can see them.",
    "",
    `1. Sign in with your email: ${siteUrl}/members/login`,
    '2. Fill in "Birthday and anniversary" and save',
    "",
    "It takes one minute.",
  ].join("\n");
}
