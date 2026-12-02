/**
 * Fields and checks for the 100th Milestone Meeting RSVP and the guestbook,
 * shared by the browser and the server (no server-only imports here).
 * Limits match public.submit_rsvp and public.submit_guestbook_entry in
 * supabase/migrations/20261202090300_write_doors.sql: names 100, phone as
 * /visit, party size 1 to 10, wish 300, relation 100.
 */
import {
  charCount,
  checkEmail,
  checkName,
  cleanOptional,
  MESSAGES,
  normaliseIndianMobile,
  type Checked,
  type FieldErrors,
  type FormStatus,
} from "./fields";

export const ATTENDEE_TYPES = [
  { value: "member", label: "Member" },
  { value: "guest", label: "Guest" },
] as const;
export type AttendeeType = (typeof ATTENDEE_TYPES)[number]["value"];

export const PARTY_SIZE = { min: 1, max: 10 } as const;

export const GUESTBOOK_LIMITS = { name: 100, message: 300 } as const;

export const RELATION_OPTIONS = ["Member", "Former member", "Guest", "Toastmaster from another club", "Family or friend"] as const;

export const CELEBRATION_MESSAGES = {
  attendeeType: "Please choose member or guest.",
  partySize: `Please choose how many people are coming, from ${PARTY_SIZE.min} to ${PARTY_SIZE.max}.`,
  rsvpConsent: "Please tick the box so the club can contact you about the meeting.",
  rsvpClosed: "RSVPs for this meeting are now closed. You are still welcome to join us.",
  wishRequired: "Please write your wish.",
  wishTooLong: `Please keep your wish to ${GUESTBOOK_LIMITS.message} characters or fewer.`,
} as const;

export type RsvpField = "full_name" | "phone" | "email" | "attendee_type" | "party_size" | "consent";
export type GuestbookField = "display_name" | "relation" | "message";

export type RsvpInput = {
  full_name: string | null;
  phone: string | null;
  email: string | null;
  attendee_type: AttendeeType;
  party_size: number;
  consent: boolean;
};

export type GuestbookInput = { display_name: string | null; relation: string | null; message: string | null };

export type RsvpFormState = FormStatus<RsvpField, { firstName: string; partySize: number }>;
export type GuestbookFormState = FormStatus<GuestbookField, { firstName: string }>;

type Raw = Record<string, string | undefined>;

/** "3" -> 3 when it is a whole number from 1 to 10, else null. */
export function parsePartySize(value: string | undefined): number | null {
  const v = (value ?? "").trim();
  if (!/^\d{1,2}$/.test(v)) return null;
  const n = Number(v);
  return n >= PARTY_SIZE.min && n <= PARTY_SIZE.max ? n : null;
}

export function checkRsvp(raw: Raw): Checked<RsvpInput, RsvpField> {
  const errors: FieldErrors<RsvpField> = {};
  const name = cleanOptional(raw.full_name);
  const nameError = checkName(name);
  if (nameError) errors.full_name = nameError;

  const phoneRaw = cleanOptional(raw.phone);
  let phone: string | null = null;
  if (phoneRaw === null) errors.phone = MESSAGES.phoneRequired;
  else {
    phone = normaliseIndianMobile(phoneRaw);
    if (!phone) errors.phone = MESSAGES.phoneInvalid;
  }

  const email = cleanOptional(raw.email);
  const emailError = checkEmail(email);
  if (emailError) errors.email = emailError;

  const type = ATTENDEE_TYPES.find((t) => t.value === raw.attendee_type)?.value;
  if (!type) errors.attendee_type = CELEBRATION_MESSAGES.attendeeType;

  const partySize = parsePartySize(raw.party_size);
  if (partySize === null) errors.party_size = CELEBRATION_MESSAGES.partySize;

  const consent = raw.consent === "yes" || raw.consent === "on";
  if (!consent) errors.consent = CELEBRATION_MESSAGES.rsvpConsent;

  if (Object.keys(errors).length > 0 || !type || partySize === null) return { ok: false, errors };
  return { ok: true, value: { full_name: name, phone, email, attendee_type: type, party_size: partySize, consent } };
}

export function checkGuestbookEntry(raw: Raw): Checked<GuestbookInput, GuestbookField> {
  const errors: FieldErrors<GuestbookField> = {};
  const name = cleanOptional(raw.display_name);
  const nameError = checkName(name);
  if (nameError) errors.display_name = nameError;

  const relation = cleanOptional(raw.relation);
  if (relation !== null && !(RELATION_OPTIONS as readonly string[]).includes(relation)) errors.relation = MESSAGES.heardFrom;

  // Keep the wish as typed (line breaks included); only blank counts as empty.
  const message = (raw.message ?? "").trim() === "" ? null : (raw.message ?? "").replace(/^ +| +$/g, "");
  if (message === null) errors.message = CELEBRATION_MESSAGES.wishRequired;
  else if (charCount(message) > GUESTBOOK_LIMITS.message) errors.message = CELEBRATION_MESSAGES.wishTooLong;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { display_name: name, relation, message } };
}

/** "Thank you, Meena. We have saved 3 places for the 100th Milestone Meeting." */
export function rsvpThanks(firstName: string, partySize: number, title = "100th Milestone Meeting"): string {
  return `Thank you, ${firstName}. We have saved ${partySize} ${partySize === 1 ? "place" : "places"} for the ${title}.`;
}
