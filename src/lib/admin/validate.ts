/**
 * Reads and checks the admin forms. Limits copy the database checks in
 * supabase/migrations/20261202090000_core_tables.sql so most mistakes are
 * explained before anything is sent. Messages are plain words.
 */
import { SETTING_KEYS, TEXT_SETTING_MAX, cleanUrl, phoneDigitsOf } from "@/lib/content/settings";
import { indiaToUtc } from "./times";
import type { AgendaRow, MeetingGuest, MeetingInput, MeetingKind, PersonInput, PersonKind, Setting } from "./types";

export type FieldErrors = Record<string, string>;
export type Parsed<T> = { ok: true; value: T } | { ok: false; fieldErrors: FieldErrors };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value.trim());
}

function str(fd: FormData, name: string): string {
  const v = fd.get(name);
  return typeof v === "string" ? v.trim() : "";
}

function all(fd: FormData, name: string): string[] {
  return fd.getAll(name).map((v) => (typeof v === "string" ? v.trim() : ""));
}

const chars = (s: string) => [...s].length;

/** The agenda (meetings.agenda): at most 60 rows; time, segment and who capped per row. */
export const AGENDA_LIMITS = { rows: 60, time: 20, item: 120, who: 120 } as const;

export const MEETING_KINDS: readonly { value: MeetingKind; label: string; hint: string }[] = [
  { value: "regular", label: "Regular meeting", hint: "A usual club meeting." },
  { value: "milestone", label: "100th Milestone Meeting", hint: "Shows on the 100th Milestone Meeting page and takes RSVPs there." },
  { value: "contest", label: "Contest", hint: "A speech contest." },
];

export const PERSON_KINDS: readonly { value: PersonKind; label: string }[] = [
  { value: "member", label: "Member" },
  { value: "alumni", label: "Former member" },
  { value: "guest_of_honour", label: "Guest of honour" },
];

/** The meeting form. `intent` is "publish" or "draft" (the button pressed). */
export function parseMeetingForm(fd: FormData): Parsed<{ meeting: MeetingInput; guests: MeetingGuest[] }> {
  const errors: FieldErrors = {};
  const numberText = str(fd, "number");
  const number = Number(numberText);
  if (!/^\d{1,6}$/.test(numberText) || number < 1) errors.number = "Enter the meeting number, for example 105.";

  let title = str(fd, "title");
  if (title === "" && !errors.number) title = `Meeting #${number}`;
  if (chars(title) > 200) errors.title = "Keep the title to 200 characters or fewer.";
  const theme = str(fd, "theme");
  if (chars(theme) > 200) errors.theme = "Keep the theme to 200 characters or fewer.";

  const date = str(fd, "date");
  const start = str(fd, "start_time");
  const end = str(fd, "end_time");
  const startsAt = indiaToUtc(date, start);
  if (!date) errors.date = "Choose the meeting date.";
  else if (!startsAt) errors.start_time = "Enter a start time, for example 4:00 PM.";
  let endsAt: string | null = null;
  if (end) {
    endsAt = indiaToUtc(date, end);
    if (!endsAt) errors.end_time = "Enter an end time, for example 6:00 PM.";
    else if (startsAt && endsAt < startsAt) errors.end_time = "The end time must be after the start time.";
  }

  const kindText = str(fd, "kind") || "regular";
  const kind = MEETING_KINDS.find((k) => k.value === kindText)?.value;
  if (!kind) errors.kind = "Choose the kind of meeting.";

  const venue = str(fd, "venue_override");
  if (chars(venue) > 300) errors.venue_override = "Keep the venue to 300 characters or fewer.";
  const recap = str(fd, "recap");
  if (chars(recap) > 10000) errors.recap = "Keep the recap to 10,000 characters or fewer.";

  const times = all(fd, "agenda_time");
  const items = all(fd, "agenda_item");
  const whos = all(fd, "agenda_who");
  const agenda: AgendaRow[] = [];
  let agendaError: string | null = null;
  for (let i = 0; i < items.length; i++) {
    const row = { time: times[i] ?? "", item: items[i], who: whos[i] ?? "" };
    if (row.item === "" && row.time === "" && row.who === "") continue; // an empty row is ignored
    if (agenda.length === AGENDA_LIMITS.rows) {
      agendaError = `Keep the agenda to ${AGENDA_LIMITS.rows} rows or fewer.`;
      break;
    }
    if (row.item === "") agendaError ??= `Agenda row ${i + 1}: say what happens (the segment).`;
    else if (chars(row.time) > AGENDA_LIMITS.time) agendaError ??= `Agenda row ${i + 1}: keep the time to ${AGENDA_LIMITS.time} characters or fewer.`;
    else if (chars(row.item) > AGENDA_LIMITS.item) agendaError ??= `Agenda row ${i + 1}: keep the segment to ${AGENDA_LIMITS.item} characters or fewer.`;
    else if (chars(row.who) > AGENDA_LIMITS.who) agendaError ??= `Agenda row ${i + 1}: keep who leads it to ${AGENDA_LIMITS.who} characters or fewer.`;
    agenda.push(row);
  }
  if (agendaError) errors.agenda = agendaError;

  const people = all(fd, "guest_person");
  const roles = all(fd, "guest_role");
  const guests: MeetingGuest[] = [];
  people.forEach((personId, i) => {
    if (personId === "") return;
    if (!isUuid(personId)) {
      errors.guests = "Choose each chief guest from the list.";
      return;
    }
    const roleLabel = roles[i] || "Chief Guest";
    if (chars(roleLabel) > 100) errors.guests = "Keep each role to 100 characters or fewer.";
    if (guests.some((g) => g.personId === personId)) errors.guests = "Each person can be listed only once.";
    guests.push({ personId, roleLabel });
  });

  const status = str(fd, "intent") === "draft" ? "draft" : "published";
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return {
    ok: true,
    value: {
      meeting: {
        number,
        title,
        theme: theme || null,
        startsAt: startsAt!,
        endsAt,
        status,
        kind: kind!,
        agenda,
        recap: recap || null,
        venueOverride: venue || null,
      },
      guests,
    },
  };
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** A plain email shape check (254 characters at most), for the forms. */
export function isEmail(value: string): boolean {
  return value.length <= 254 && EMAIL.test(value);
}

const PHONE = /^\+?[0-9][0-9 ()-]{4,19}$/;

export function parsePersonForm(fd: FormData): Parsed<PersonInput> {
  const errors: FieldErrors = {};
  const fullName = str(fd, "full_name");
  if (fullName === "") errors.full_name = "Enter the person's full name.";
  else if (chars(fullName) > 100) errors.full_name = "Keep the name to 100 characters or fewer.";
  const kind = PERSON_KINDS.find((k) => k.value === str(fd, "kind"))?.value;
  if (!kind) errors.kind = "Choose member, former member or guest of honour.";
  const bio = str(fd, "bio");
  if (chars(bio) > 2000) errors.bio = "Keep the bio to 2,000 characters or fewer.";
  const phone = str(fd, "phone");
  if (phone && (chars(phone) > 20 || !PHONE.test(phone))) errors.phone = "Enter a phone number with digits only, for example +91 90000 00000.";
  const email = str(fd, "email");
  if (email && (chars(email) > 254 || !EMAIL.test(email))) errors.email = "Enter an email address like name@example.com.";
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  const on = (name: string) => fd.get(name) === "on";
  return {
    ok: true,
    value: {
      fullName,
      kind: kind!,
      bio: bio || null,
      phone: phone || null,
      email: email || null,
      consentProfile: on("consent_profile"),
      consentPhoto: on("consent_photo"),
      consentPhone: on("consent_phone"),
      consentEmail: on("consent_email"),
    },
  };
}

/** Field names in the settings form: "s:<key>" for the value, "p:<key>" for the public switch. */
export const settingField = (key: string) => `s:${key}`;
export const publicField = (key: string) => `p:${key}`;

export function parseSettingsForm(fd: FormData): Parsed<Setting[]> {
  const errors: FieldErrors = {};
  const rows: Setting[] = [];
  for (const k of SETTING_KEYS) {
    const value = str(fd, settingField(k.key));
    const field = settingField(k.key);
    if (value === "") {
      if (!k.optional) errors[field] = `Enter the ${k.label.toLowerCase()}.`;
    } else if (chars(value) > TEXT_SETTING_MAX) {
      errors[field] = `Keep this to ${TEXT_SETTING_MAX} characters or fewer.`;
    } else if (k.kind === "phone" && !phoneDigitsOf(value)) {
      errors[field] = "Enter a phone number with the country code, for example +91 91599 81834.";
    } else if (k.kind === "url" && !cleanUrl(value)) {
      errors[field] = "Enter the full address, starting https://";
    }
    rows.push({ key: k.key, value, isPublic: k.hasPublicSwitch ? fd.get(publicField(k.key)) === "on" : true });
  }
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return { ok: true, value: rows };
}

export function parseNewPassword(fd: FormData): Parsed<string> {
  const password = typeof fd.get("password") === "string" ? (fd.get("password") as string) : "";
  const again = typeof fd.get("password_again") === "string" ? (fd.get("password_again") as string) : "";
  if (password.length < 8) return { ok: false, fieldErrors: { password: "Use at least 8 characters." } };
  if (password.length > 72) return { ok: false, fieldErrors: { password: "Use 72 characters or fewer." } };
  if (password !== again) return { ok: false, fieldErrors: { password_again: "The two passwords are not the same." } };
  return { ok: true, value: password };
}
