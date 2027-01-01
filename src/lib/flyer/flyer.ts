/**
 * The meeting flyer (1 Jan 2027): what goes on the picture, the WhatsApp
 * caption and the Thursday email. Pure functions. The flyer is public, so it
 * is made only from what the public read doors return: a name shows only with
 * that person's "Show this person on the website" switch.
 */
import { formatInIndia } from "@/lib/datetime";
import { speakerSlots } from "@/lib/roles/agenda";
import { cleanRoleText } from "@/lib/roles/roles";
import { slotNameKey } from "@/lib/roles/site-booking";

/** site_settings: where the Thursday flyer email goes; blank or missing is off. Never public. */
export const FLYER_EMAIL_KEY = "flyer.alert_email";

/** A role as either board gives it. name: null when booked but not to be shown. */
export type FlyerRole = { roleName: string; booked: boolean; name: string | null };

export type FlyerInput = {
  number: number;
  /** ISO UTC. */
  startsAt: string;
  endsAt: string;
  theme: string | null;
  chiefGuests: { name: string; role: string }[];
  roles: FlyerRole[];
  venueName: string;
  address: string;
  /** null while the club has no approved number. */
  contact: { name: string; phone: string } | null;
  clubName: string;
  siteUrl: string;
};

export type FlyerPerson = { role: string; name: string };

export type Flyer = {
  number: number;
  theme: string | null;
  date: string;
  time: string;
  venueName: string;
  address: string;
  people: FlyerPerson[];
  contact: { name: string; phone: string } | null;
  clubName: string;
  /** The guest form with this meeting picked; also the QR code. */
  visitUrl: string;
  /** What an admin may still want to fill in, in plain words. */
  gaps: string[];
};

const KEY_ROLES = [
  { label: "Toastmaster of the Day", keys: ["toastmaster of the day", "tmod"] },
  { label: "General Evaluator", keys: ["general evaluator"] },
  { label: "Table Topics Master", keys: ["table topics master", "table topic master"] },
] as const;
const KEYNOTE = /^(educational speaker|keynote speakers?)(?: \d{1,2})?$/;

const named = (r: FlyerRole) => (r.booked && r.name && r.name !== "Guest" ? cleanRoleText(r.name) : null);

export function buildFlyer(input: FlyerInput): Flyer {
  const people: FlyerPerson[] = input.chiefGuests.map((g) => ({ role: cleanRoleText(g.role), name: cleanRoleText(g.name) }));
  const gaps: string[] = [];
  if (!input.theme?.trim()) gaps.push("The theme is not filled in, so the flyer has a general line instead.");
  for (const { label, keys } of KEY_ROLES) {
    const role = input.roles.find((r) => (keys as readonly string[]).includes(slotNameKey(r.roleName)));
    const name = role && named(role);
    if (name) people.push({ role: label, name });
    else gaps.push(role?.booked ? `${label} is booked, but that person's name is not allowed on the website, so it is left out.` : `${label} is not booked yet.`);
  }
  for (const r of input.roles.filter((x) => KEYNOTE.test(slotNameKey(x.roleName)))) {
    const name = named(r);
    if (name) people.push({ role: cleanRoleText(r.roleName), name });
  }
  const speakers = speakerSlots(input.roles).flatMap((r) => named(r) ?? []);
  if (speakers.length > 0) people.push({ role: speakers.length === 1 ? "Speaker" : "Speakers", name: speakers.join(", ") });
  return {
    number: input.number,
    theme: input.theme?.trim() ? cleanRoleText(input.theme) : null,
    date: formatInIndia(input.startsAt, "date"),
    time: formatInIndia(input.startsAt, "time", input.endsAt),
    venueName: input.venueName,
    address: input.address,
    people,
    contact: input.contact,
    clubName: input.clubName,
    visitUrl: `${input.siteUrl}/visit?m=${input.number}`,
    gaps,
  };
}

/** The flyer's big line. A meeting on another day does not say Sunday. */
export const flyerHeadline = (f: Pick<Flyer, "theme" | "date">) => f.theme ?? `Find your voice this ${f.date.split(",")[0]}`;

const HEADLINE_SIZES = [116, 96, 76, 62, 50, 40, 32] as const;
/** Pixels across the page for the headline, and a safe average letter width of Montserrat 700. */
const HEADLINE_WIDTH = 936;
const LETTER = 0.64;

/** The biggest headline size that fits in this height; the smallest one when none does. */
export function headlineSize(text: string, height: number): number {
  const fits = (size: number) => {
    const perLine = Math.floor(HEADLINE_WIDTH / (size * LETTER));
    let lines = 1;
    let used = 0;
    for (const word of text.split(" ")) {
      const n = [...word].length;
      if (n > perLine) return false;
      if (used > 0 && used + 1 + n > perLine) {
        lines += 1;
        used = n;
      } else used += (used > 0 ? 1 : 0) + n;
    }
    return lines * size * 1.12 <= height;
  };
  return HEADLINE_SIZES.find(fits) ?? HEADLINE_SIZES[HEADLINE_SIZES.length - 1];
}

/** The WhatsApp caption (bold with *). */
export function flyerCaption(f: Flyer): string {
  return [
    `🎤 *This ${f.date.split(",")[0]} at ${f.clubName}!*`,
    "",
    f.theme ? `✨ *Meeting #${f.number}: "${f.theme}"*` : `✨ *Meeting #${f.number}*`,
    `📅 ${f.date}`,
    `🕓 ${f.time}`,
    `📍 ${f.venueName}`,
    ...(f.people.length > 0 ? ["", ...f.people.map((p) => `🎙️ ${p.role}: ${p.name}`)] : []),
    "",
    "👉 Guests are welcome. Guest visits are free.",
    `Register here: ${f.visitUrl}`,
    ...(f.contact ? [`📞 ${f.contact.name}: ${f.contact.phone}`] : []),
    "",
    "See you there! 🙌",
  ].join("\n");
}

export const flyerFileName = (number: number) => `meeting-${number}-flyer.png`;

/** The Thursday email to one admin address. The picture is attached. */
export function flyerEmail(f: Flyer, pageUrl: string): { subject: string; text: string } {
  return {
    subject: `Flyer ready: Meeting #${f.number}, ${f.date}`,
    text: [
      "The flyer is attached. To share it, open this page on your phone and tap Share on WhatsApp:",
      pageUrl,
      "",
      ...(f.gaps.length > 0 ? ["Before you share:", ...f.gaps.map((g) => `- ${g}`), "The page makes a new flyer as soon as you fill these in.", ""] : []),
      "Caption to copy:",
      "",
      flyerCaption(f),
    ].join("\n"),
  };
}
