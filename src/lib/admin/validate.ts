/**
 * Reads and checks the admin forms. Limits copy the database checks in
 * supabase/migrations/20261202090000_core_tables.sql so most mistakes are
 * explained before anything is sent. Messages are plain words.
 */
import { SETTING_KEYS, TEXT_SETTING_MAX, cleanUrl, normalizeMultiline, phoneDigitsOf } from "@/lib/content/settings";
import { indiaToUtc } from "./times";
import { OFFICER_ROLES } from "@/lib/content/officer-roles";
import { cleanResourceUrl, isResourceCategory, RESOURCE_NOTE_MAX, RESOURCE_TITLE_MAX, type ResourceInput } from "@/lib/resources/resources";
import type { AgendaRow, AwardCategory, FaqInput, MeetingGuest, MeetingInput, MeetingKind, PersonInput, PersonKind, Setting, TestimonialInput } from "./types";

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

/** A leader's message for a meeting (meeting_guests.message) and an officer's note (officer_terms.note). */
export const LEADER_MESSAGE_MAX = 1000;
export const OFFICER_NOTE_MAX = 400;
export const ROLE_LABEL_MAX = 100;
/** The line under a member's name on their quote (testimonials.byline). */
export const BYLINE_MAX = 80;

/** Plain text from a text box: Windows line ends made plain, spaces at the ends removed; empty means none. */
function multiline(v: FormDataEntryValue | null | undefined): string {
  return typeof v === "string" ? normalizeMultiline(v) : "";
}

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
  const messages = fd.getAll("guest_message").map(multiline);
  const guests: MeetingGuest[] = [];
  people.forEach((personId, i) => {
    if (personId === "") return;
    if (!isUuid(personId)) {
      errors.guests = "Choose each chief guest from the list.";
      return;
    }
    const roleLabel = roles[i] || "Chief Guest";
    if (chars(roleLabel) > ROLE_LABEL_MAX) errors.guests = `Keep each role to ${ROLE_LABEL_MAX} characters or fewer.`;
    if (guests.some((g) => g.personId === personId)) errors.guests = "Each person can be listed only once.";
    const message = messages[i] ?? "";
    if (chars(message) > LEADER_MESSAGE_MAX) errors.guests = `Chief guest ${i + 1}: keep the message to ${LEADER_MESSAGE_MAX} characters or fewer.`;
    guests.push({ personId, roleLabel, message: message || null });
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

/** people.t360_name (role board): at most 100 characters, no control characters (C0, DEL, C1) and no format characters that hide or reorder text (U+200B to U+200F, U+202A to U+202E, U+2066 to U+2069). */
export const T360_NAME_MAX = 100;
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;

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
  const t360Name = str(fd, "t360_name");
  if (chars(t360Name) > T360_NAME_MAX) errors.t360_name = "Keep the name in T360 to 100 characters or fewer.";
  else if (CONTROL_CHARS.test(t360Name)) errors.t360_name = "Write the name in T360 on one line, without special characters.";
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
      t360Name: t360Name || null,
    },
  };
}

/** Field names in the settings form: "s:<key>" for the value, "p:<key>" for the public switch. */
export const settingField = (key: string) => `s:${key}`;
export const publicField = (key: string) => `p:${key}`;

export function parseSettingsForm(fd: FormData): Parsed<Setting[]> {
  const errors: FieldErrors = {};
  const rows: Setting[] = [];
  const isOn = (key: string) => fd.get(settingField(key)) === "on";
  for (const k of SETTING_KEYS) {
    const field = settingField(k.key);
    if (k.kind === "switch") {
      rows.push({ key: k.key, value: isOn(k.key), isPublic: true });
      continue;
    }
    const value = k.kind === "multiline" ? normalizeMultiline(str(fd, field)) : str(fd, field);
    const max = k.maxLength ?? TEXT_SETTING_MAX;
    if (value === "") {
      if (!k.optional) errors[field] = `Enter the ${k.label.toLowerCase()}.`;
    } else if (chars(value) > max) {
      errors[field] = `Keep this to ${max} characters or fewer.`;
    } else if (k.kind === "phone" && !phoneDigitsOf(value)) {
      errors[field] = "Enter a phone number with the country code, for example +91 91599 81834.";
    } else if (k.kind === "url" && !cleanUrl(value)) {
      errors[field] = "Enter the full address, starting https://";
    }
    const isPublic = k.hasPublicSwitch ? fd.get(publicField(k.key)) === "on" : k.publicWhen ? isOn(k.publicWhen) : true;
    rows.push({ key: k.key, value, isPublic });
  }
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return { ok: true, value: rows };
}

/** Supabase Auth's minimum password length for this project (Authentication, Providers, Email). */
export const PASSWORD_MIN = 10;

export function parseNewPassword(fd: FormData): Parsed<string> {
  const password = typeof fd.get("password") === "string" ? (fd.get("password") as string) : "";
  const again = typeof fd.get("password_again") === "string" ? (fd.get("password_again") as string) : "";
  if (password.length < PASSWORD_MIN) return { ok: false, fieldErrors: { password: `Use at least ${PASSWORD_MIN} characters.` } };
  if (password.length > 72) return { ok: false, fieldErrors: { password: "Use 72 characters or fewer." } };
  if (password !== again) return { ok: false, fieldErrors: { password_again: "The two passwords are not the same." } };
  return { ok: true, value: password };
}

// Club content forms (Wave 2) ---------------------------------------------------

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** An optional meeting number field: null when empty, undefined when it is not a number. */
function optionalNumber(fd: FormData, name: string): number | null | undefined {
  const v = str(fd, name);
  if (v === "") return null;
  return /^\d{1,6}$/.test(v) && Number(v) > 0 ? Number(v) : undefined;
}

const on = (fd: FormData, name: string) => fd.get(name) === "on";

export const AWARD_CATEGORIES: readonly { value: AwardCategory; label: string }[] = [
  { value: "meeting_award", label: "Meeting award" },
  { value: "contest", label: "Contest" },
  { value: "pathways", label: "Pathways" },
];

/** Usual meeting award names, offered as suggestions. */
export const AWARD_TITLES = ["Best Speaker", "Best Evaluator", "Best Table Topics Speaker", "Best Role Player", "Best TAG Role Player"] as const;

export type AwardForm = {
  category: AwardCategory;
  title: string;
  personId: string;
  /** Typed meeting number; the action finds the meeting. */
  meetingNumber: number | null;
  /** YYYY-MM-DD, or null to use the meeting's date. */
  awardedOn: string | null;
  published: boolean;
};

export function parseAwardForm(fd: FormData): Parsed<AwardForm> {
  const errors: FieldErrors = {};
  const category = AWARD_CATEGORIES.find((c) => c.value === str(fd, "category"))?.value;
  if (!category) errors.category = "Choose meeting award, contest or Pathways.";
  const title = str(fd, "title");
  if (title === "") errors.title = 'Say what the award is, for example "Best Speaker".';
  else if (chars(title) > 200) errors.title = "Keep the award name to 200 characters or fewer.";
  const personId = str(fd, "person_id");
  if (!isUuid(personId)) errors.person_id = "Choose the person from the list.";
  const meetingNumber = optionalNumber(fd, "meeting_number");
  if (meetingNumber === undefined) errors.meeting_number = "Enter a meeting number like 105, or leave it empty.";
  const date = str(fd, "awarded_on");
  if (date !== "" && !isDate(date)) errors.awarded_on = "Choose the date of the award.";
  else if (date === "" && meetingNumber === null) errors.awarded_on = "Choose the date of the award, or enter the meeting number.";
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return {
    ok: true,
    value: { category: category!, title, personId, meetingNumber: meetingNumber ?? null, awardedOn: date || null, published: on(fd, "published") },
  };
}

export const MILESTONE_KINDS: readonly { value: string; label: string }[] = [
  { value: "milestone", label: "Milestone meeting" },
  { value: "contest", label: "Contest" },
  { value: "charter", label: "Charter" },
  { value: "other", label: "Something else" },
];

export const MILESTONE_BODY_MAX = 500;

export type MilestoneForm = {
  happenedOn: string;
  title: string;
  body: string | null;
  kind: string;
  meetingNumber: number | null;
  published: boolean;
};

export function parseMilestoneForm(fd: FormData): Parsed<MilestoneForm> {
  const errors: FieldErrors = {};
  const happenedOn = str(fd, "happened_on");
  if (!isDate(happenedOn)) errors.happened_on = "Choose the date it happened.";
  const title = str(fd, "title");
  if (title === "") errors.title = "Give the milestone a short title.";
  else if (chars(title) > 200) errors.title = "Keep the title to 200 characters or fewer.";
  const body = str(fd, "body");
  if (chars(body) > MILESTONE_BODY_MAX) errors.body = `Keep the story to ${MILESTONE_BODY_MAX} characters or fewer.`;
  const kind = MILESTONE_KINDS.find((k) => k.value === (str(fd, "kind") || "other"))?.value;
  if (!kind) errors.kind = "Choose what kind of milestone this is.";
  const meetingNumber = optionalNumber(fd, "meeting_number");
  if (meetingNumber === undefined) errors.meeting_number = "Enter a meeting number like 105, or leave it empty.";
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return { ok: true, value: { happenedOn, title, body: body || null, kind: kind!, meetingNumber: meetingNumber ?? null, published: on(fd, "published") } };
}

export function parseFaqForm(fd: FormData): Parsed<FaqInput> {
  const errors: FieldErrors = {};
  const question = str(fd, "question");
  if (question === "") errors.question = "Write the question.";
  else if (chars(question) > 300) errors.question = "Keep the question to 300 characters or fewer.";
  const answer = str(fd, "answer");
  if (answer === "") errors.answer = "Write the answer. A question without an answer is not shown.";
  else if (chars(answer) > 2000) errors.answer = "Keep the answer to 2,000 characters or fewer.";
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return { ok: true, value: { question, answer, published: on(fd, "published") } };
}

export function parseResourceForm(fd: FormData): Parsed<ResourceInput> {
  const errors: FieldErrors = {};
  const title = str(fd, "title");
  if (title === "") errors.title = "Write a title.";
  else if (chars(title) > RESOURCE_TITLE_MAX) errors.title = `Keep the title to ${RESOURCE_TITLE_MAX} characters or fewer.`;
  const url = cleanResourceUrl(str(fd, "url"));
  if (!url) errors.url = "Paste the full link, starting with https://";
  const category = str(fd, "category");
  if (!isResourceCategory(category)) errors.category = "Choose the group from the list.";
  const note = str(fd, "note");
  if (chars(note) > RESOURCE_NOTE_MAX) errors.note = `Keep the note to ${RESOURCE_NOTE_MAX} characters or fewer.`;
  if (Object.keys(errors).length > 0 || !url || !isResourceCategory(category)) return { ok: false, fieldErrors: errors };
  return { ok: true, value: { category, title, url, note: note || null, published: on(fd, "published") } };
}

export const QUOTE_MAX = 400;

export function parseTestimonialForm(fd: FormData): Parsed<TestimonialInput> {
  const errors: FieldErrors = {};
  const personId = str(fd, "person_id");
  if (!isUuid(personId)) errors.person_id = "Choose the person from the list.";
  const quote = str(fd, "quote");
  if (quote === "") errors.quote = "Write their words.";
  else if (chars(quote) > QUOTE_MAX) errors.quote = `Keep the quote to ${QUOTE_MAX} characters or fewer.`;
  const byline = multiline(fd.get("byline"));
  if (/[\r\n]/.test(byline)) errors.byline = "Keep it to one line.";
  else if (chars(byline) > BYLINE_MAX) errors.byline = `Keep the line to ${BYLINE_MAX} characters or fewer.`;
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return { ok: true, value: { personId, quote, byline: byline || null, consent: on(fd, "consent"), published: on(fd, "published") } };
}

export type OfficerForm = { personId: string; role: string; termLabel: string; sortOrder: number; note: string | null };

/** "2026-27": a year and the next year's last two digits. */
export function isTermLabel(value: string): boolean {
  const m = /^(\d{4})-(\d{2})$/.exec(value);
  return !!m && (Number(m[1]) + 1) % 100 === Number(m[2]);
}

export function parseOfficerForm(fd: FormData): Parsed<OfficerForm> {
  const errors: FieldErrors = {};
  const termLabel = str(fd, "term_label");
  if (!isTermLabel(termLabel)) errors.term_label = "Write the term like 2026-27.";
  const role = OFFICER_ROLES.find((r) => r === str(fd, "role"));
  if (!role) errors.role = "Choose the role from the list.";
  const personId = str(fd, "person_id");
  if (!isUuid(personId)) errors.person_id = "Choose the person from the list.";
  const orderText = str(fd, "sort_order");
  let sortOrder = role ? OFFICER_ROLES.indexOf(role) : 0;
  if (orderText !== "") {
    if (!/^\d{1,3}$/.test(orderText)) errors.sort_order = "Enter a whole number, for example 0 for the first.";
    else sortOrder = Number(orderText);
  }
  const note = multiline(fd.get("note"));
  if (chars(note) > OFFICER_NOTE_MAX) errors.note = `Keep the note to ${OFFICER_NOTE_MAX} characters or fewer.`;
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return { ok: true, value: { personId, role: role!, termLabel, sortOrder, note: note || null } };
}

export type LeaderForm = { meetingId: string; fullName: string; roleLabel: string };

/** A new leader added from a meeting's screen: their name and their role at the meeting. */
export function parseLeaderForm(fd: FormData): Parsed<LeaderForm> {
  const errors: FieldErrors = {};
  const meetingId = str(fd, "meeting_id");
  if (!isUuid(meetingId)) errors.meeting_id = "That meeting was not found. Please reload the page.";
  const fullName = str(fd, "full_name");
  if (fullName === "") errors.leader_name = "Enter the leader's full name.";
  else if (chars(fullName) > 100) errors.leader_name = "Keep the name to 100 characters or fewer.";
  const roleLabel = str(fd, "role_label") || "Chief Guest";
  if (chars(roleLabel) > ROLE_LABEL_MAX) errors.leader_role = `Keep the role to ${ROLE_LABEL_MAX} characters or fewer.`;
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return { ok: true, value: { meetingId, fullName, roleLabel } };
}

/** The list with one id moved one place up or down; null if it cannot move. */
export function movedOrder(ids: readonly string[], id: string, direction: string): string[] | null {
  const i = ids.indexOf(id);
  const j = direction === "up" ? i - 1 : direction === "down" ? i + 1 : -1;
  if (i < 0 || j < 0 || j >= ids.length) return null;
  const next = [...ids];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
