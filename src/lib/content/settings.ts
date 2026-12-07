/**
 * Site settings the admin can change, stored in public.site_settings as
 * key -> JSON string. The keys below are stable: the public pages read them
 * through public_settings(), and anything missing or unusable falls back to
 * the seed (src/content/seed.ts). Keep this list and docs/database.md in step.
 */
import type { PresidentMessage, SiteSettings } from "./types";

/** "multiline" keeps line breaks; "switch" is an on or off value (stored as JSON true or false). */
export type SettingKind = "text" | "phone" | "url" | "multiline" | "switch";

export type SettingKey = {
  key: string;
  label: string;
  hint?: string;
  kind: SettingKind;
  group: "Meeting day and time" | "Venue" | "Contact person" | "Social media" | "President's message";
  optional?: boolean;
  /** Longest value allowed (characters); TEXT_SETTING_MAX when not set. */
  maxLength?: number;
  /** Only the contact phone has a "show on the website" switch; every other setting is always public. */
  hasPublicSwitch?: boolean;
  /** Public only while this switch setting is on (the President's message and name follow president.consent). */
  publicWhen?: string;
  /** Current value in the seed (shown when the database has none). */
  seed: (s: SiteSettings) => string;
};

export const SETTING_KEYS: readonly SettingKey[] = [
  { key: "schedule.weekday", label: "Meeting day", hint: "For example: Sunday", kind: "text", group: "Meeting day and time", seed: (s) => s.schedule.weekday },
  { key: "schedule.start_time", label: "Starts at", hint: "For example: 4:00 PM", kind: "text", group: "Meeting day and time", seed: (s) => s.schedule.startTime },
  { key: "schedule.end_time", label: "Ends at", hint: "For example: 6:00 PM", kind: "text", group: "Meeting day and time", seed: (s) => s.schedule.endTime },
  { key: "schedule.arrive_by", label: "Guests should arrive by", hint: "For example: 3:45 PM", kind: "text", group: "Meeting day and time", seed: (s) => s.schedule.arriveBy },
  { key: "venue.name", label: "Venue name", kind: "text", group: "Venue", seed: (s) => s.venue.name },
  { key: "venue.street_address", label: "Street address", kind: "text", group: "Venue", seed: (s) => s.venue.streetAddress },
  { key: "venue.locality", label: "Area", hint: "For example: Pallikaranai", kind: "text", group: "Venue", seed: (s) => s.venue.locality },
  { key: "venue.city", label: "City", kind: "text", group: "Venue", seed: (s) => s.venue.city },
  { key: "venue.postal_code", label: "PIN code", kind: "text", group: "Venue", seed: (s) => s.venue.postalCode },
  { key: "contact.name", label: "Contact name", hint: "The person guests can call or message", kind: "text", group: "Contact person", seed: (s) => s.contact.name },
  { key: "contact.role", label: "Their club role", hint: "For example: Vice President Membership", kind: "text", group: "Contact person", seed: (s) => s.contact.role },
  {
    key: "contact.phone",
    label: "Contact phone",
    hint: "With the country code, for example +91 91599 81834. Used for the Call buttons, and for WhatsApp when the WhatsApp number below is empty.",
    kind: "phone",
    group: "Contact person",
    hasPublicSwitch: true,
    seed: (s) => s.contact.phoneDisplay,
  },
  {
    key: "contact.whatsapp",
    label: "WhatsApp number",
    hint: "Leave empty to use the contact phone for WhatsApp.",
    kind: "phone",
    group: "Contact person",
    optional: true,
    seed: () => "",
  },
  { key: "social.facebook", label: "Facebook page", hint: "The full address, starting https://", kind: "url", group: "Social media", optional: true, seed: (s) => s.social.facebook ?? "" },
  { key: "social.instagram", label: "Instagram page", hint: "The full address, starting https://", kind: "url", group: "Social media", optional: true, seed: (s) => s.social.instagram ?? "" },
  { key: "social.linkedin", label: "LinkedIn page", hint: "The full address, starting https://", kind: "url", group: "Social media", optional: true, seed: (s) => s.social.linkedin ?? "" },
  { key: "social.whatsapp_channel", label: "WhatsApp channel", hint: "The full address, starting https://whatsapp.com/channel/", kind: "url", group: "Social media", optional: true, seed: (s) => s.social.whatsappChannel ?? "" },
  { key: "social.youtube", label: "YouTube channel", hint: "The full address, starting https://", kind: "url", group: "Social media", optional: true, seed: (s) => s.social.youtube ?? "" },
  {
    key: "president.message",
    label: "President's message",
    hint: "Plain text, up to 800 characters. Line breaks are kept. Shows on the home page and the ExCom page only when the name is filled in and the switch below is on.",
    kind: "multiline",
    group: "President's message",
    optional: true,
    maxLength: 800,
    publicWhen: "president.consent",
    seed: () => "",
  },
  {
    key: "president.name",
    label: "President's name",
    hint: "As it should appear under the message, up to 100 characters.",
    kind: "text",
    group: "President's message",
    optional: true,
    maxLength: 100,
    publicWhen: "president.consent",
    seed: () => "",
  },
  {
    key: "president.consent",
    label: "The President agreed to this message, name and photo being on the website",
    hint: "Turn this on only after the President has said yes. Turn it off to take the message off the website.",
    kind: "switch",
    group: "President's message",
    seed: () => "",
  },
];

export const PRESIDENT_MESSAGE_MAX = 800;
export const PRESIDENT_NAME_MAX = 100;

/** Line breaks as "\n" (browsers send "\r\n" from a text box), without spaces around the whole text. */
export function normalizeMultiline(value: string): string {
  return value.replace(/\r\n?/g, "\n").trim();
}

export const TEXT_SETTING_MAX = 200;

/**
 * "+91 91599 81834" -> "919159981834". A 10 digit number without a country
 * code is taken as Indian. null when it is not a usable phone number.
 */
export function phoneDigitsOf(value: string): string | null {
  const v = value.trim();
  if (!/^\+?[0-9][0-9 ()-]{4,24}$/.test(v)) return null;
  const digits = v.replace(/\D/g, "");
  if (!v.startsWith("+") && digits.length === 10) return `91${digits}`;
  if (v.startsWith("+") && digits.length >= 8 && digits.length <= 15) return digits;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

/** An https address, or null. */
export function cleanUrl(value: string): string | null {
  const v = value.trim();
  if (v === "" || v.length > 300) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  return v === "" || v.length > TEXT_SETTING_MAX ? null : v;
}

/**
 * The President's message, only when the consent switch is on (JSON true) and
 * both the message and the name are there and within their limits. The door
 * returns the message and name only while consent is on (is_public follows it).
 */
function presidentFrom(rows: readonly { key: string; value: unknown }[]): PresidentMessage | null {
  const value = (key: string) => rows.find((r) => r.key === key)?.value;
  if (value("president.consent") !== true) return null;
  const message = value("president.message");
  const name = value("president.name");
  if (typeof message !== "string" || typeof name !== "string") return null;
  const m = normalizeMultiline(message);
  const n = name.trim();
  if (!m || !n || [...m].length > PRESIDENT_MESSAGE_MAX || [...n].length > PRESIDENT_NAME_MAX) return null;
  return { message: m, name: n };
}

/** The public settings rows over the seed: each usable row replaces the seed value, anything else keeps it. */
export function settingsFromRows(rows: readonly { key: string; value: unknown }[], seed: SiteSettings): SiteSettings {
  const get = (key: string) => text(rows.find((r) => r.key === key)?.value);
  const s: SiteSettings = structuredClone(seed);
  s.schedule.weekday = get("schedule.weekday") ?? s.schedule.weekday;
  s.schedule.startTime = get("schedule.start_time") ?? s.schedule.startTime;
  s.schedule.endTime = get("schedule.end_time") ?? s.schedule.endTime;
  s.schedule.arriveBy = get("schedule.arrive_by") ?? s.schedule.arriveBy;
  s.venue.name = get("venue.name") ?? s.venue.name;
  s.venue.streetAddress = get("venue.street_address") ?? s.venue.streetAddress;
  s.venue.locality = get("venue.locality") ?? s.venue.locality;
  s.venue.city = get("venue.city") ?? s.venue.city;
  s.venue.postalCode = get("venue.postal_code") ?? s.venue.postalCode;
  s.contact.name = get("contact.name") ?? s.contact.name;
  s.contact.role = get("contact.role") ?? s.contact.role;

  const phone = get("contact.phone");
  const phoneDigits = phone ? phoneDigitsOf(phone) : null;
  if (phone && phoneDigits) {
    s.contact.phoneDisplay = phone;
    s.contact.phoneDigits = phoneDigits;
    s.contact.whatsappDigits = phoneDigits;
  }
  const wa = get("contact.whatsapp");
  const waDigits = wa ? phoneDigitsOf(wa) : null;
  if (waDigits) s.contact.whatsappDigits = waDigits;

  for (const [name, key] of [
    ["facebook", "facebook"],
    ["instagram", "instagram"],
    ["linkedin", "linkedin"],
    ["whatsappChannel", "whatsapp_channel"],
    ["youtube", "youtube"],
  ] as const) {
    const url = get(`social.${key}`);
    const clean = url ? cleanUrl(url) : null;
    if (clean) s.social[name] = clean;
  }
  s.president = presidentFrom(rows) ?? s.president;
  return s;
}
