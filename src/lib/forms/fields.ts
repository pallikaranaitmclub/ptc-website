/**
 * Form fields, limits and checks shared by the browser and the server.
 * Limits match the database write doors (supabase/migrations/*_write_doors.sql):
 * names 100, phone 20, email 254, heard_from 100, contact message 1000.
 * The server runs these checks again before it calls a door, and the door
 * checks once more, so the browser check is only a convenience.
 */

export const LIMITS = {
  name: 100,
  phone: 20,
  email: 254,
  heardFrom: 100,
  message: 1000,
} as const;

export const HEARD_FROM_OPTIONS = ["WhatsApp", "LinkedIn", "Instagram", "Google", "A friend or member", "Other"] as const;

/** Name of the hidden field bots fill in. People never see it. */
export const HONEYPOT_FIELD = "company";
/** Name of the field the Turnstile widget fills with its token. */
export const TURNSTILE_FIELD = "cf-turnstile-response";

export type GuestField = "full_name" | "phone" | "email" | "visit_date" | "heard_from" | "consent";
export type ContactField = "full_name" | "phone" | "email" | "message" | "consent" | "phone_or_email";
export type FieldErrors<F extends string> = Partial<Record<F, string>>;

export const MESSAGES = {
  nameRequired: "Please enter your name.",
  nameTooLong: `Please keep your name to ${LIMITS.name} characters or fewer.`,
  phoneRequired: "Please enter your mobile number.",
  phoneInvalid: "Please enter a 10 digit Indian mobile number, for example +91 90000 00001.",
  contactPhoneInvalid: "Please enter a mobile number, for example +91 90000 00001.",
  emailInvalid: "Please check your email address, for example name@example.com.",
  visitDate: "Please choose one of the Sundays listed.",
  heardFrom: "Please choose one of the options listed.",
  guestConsent: "Please tick the box so the club can contact you about your visit.",
  contactConsent: "Please tick the box so the club can reply to you.",
  messageRequired: "Please write your message.",
  messageTooLong: `Please keep your message to ${LIMITS.message} characters or fewer.`,
  phoneOrEmail: "Please give a phone number or an email address, so we can reply.",
  generic: "Sorry, the form is not working right now. Please message us on WhatsApp.",
  rateLimited: "Please try again in a few minutes.",
  turnstile: "We could not check that you are a person. Please try again.",
  turnstileNotReady: "The spam check is still loading. Please wait a moment and press the button again.",
  fixErrors: "Please fix the highlighted fields and try again.",
} as const;

/** Characters as Postgres counts them (code points), so emoji count once. */
export function charCount(value: string): number {
  return [...value].length;
}

/** Trim like Postgres btrim(): spaces only. Empty becomes null. */
export function cleanOptional(value: string | null | undefined): string | null {
  const v = (value ?? "").replace(/^ +| +$/g, "");
  return v === "" ? null : v;
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** The doors' phone rule: digits, spaces and + ( ) -, at most 20 characters. */
const DOOR_PHONE = /^\+?[0-9][0-9 ()-]{4,19}$/;

/**
 * An Indian mobile number in a friendly format, or null if it is not one.
 * Accepts +91, 91 or 0 in front and spaces, hyphens or brackets anywhere.
 */
export function normaliseIndianMobile(value: string): string | null {
  const compact = value.replace(/[\s()-]/g, "");
  const match = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(compact);
  if (!match) return null;
  const digits = match[1];
  return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
}

/** Indian mobile, or an international number that starts with + and fits the door's rule. */
function normaliseContactPhone(value: string): string | null {
  const indian = normaliseIndianMobile(value);
  if (indian) return indian;
  if (value.startsWith("+") && !value.startsWith("+91") && DOOR_PHONE.test(value) && value.length <= LIMITS.phone) {
    return value;
  }
  return null;
}

export function checkEmail(value: string | null): string | undefined {
  if (value === null) return undefined;
  if (charCount(value) > LIMITS.email || !EMAIL.test(value)) return MESSAGES.emailInvalid;
  return undefined;
}

export function checkName(value: string | null): string | undefined {
  if (value === null) return MESSAGES.nameRequired;
  if (charCount(value) > LIMITS.name) return MESSAGES.nameTooLong;
  return undefined;
}

export type GuestInput = {
  full_name: string | null;
  phone: string | null;
  email: string | null;
  visit_date: string | null;
  heard_from: string | null;
  consent: boolean;
  /** Ticked "Email me about future meetings" (thank-you and come-again emails). */
  email_opt_in: boolean;
  /** The member's invite code from the link (/visit?by=...), or null. Never an error: a wrong one is ignored. */
  invite_code: string | null;
};

/** Name of the hidden field that carries the invite link's "by" code. */
export const INVITE_FIELD = "by";
/** An invite code as public.invite_codes stores it: 16 lower-case hex characters. */
export const isInviteCode = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{16}$/.test(v);

export type ContactInput = {
  full_name: string | null;
  phone: string | null;
  email: string | null;
  message: string | null;
  consent: boolean;
};

type Raw = Record<string, string | undefined>;

export type Checked<T, F extends string> = { ok: true; value: T } | { ok: false; errors: FieldErrors<F> };

/**
 * Check a guest registration. `allowedDates` are the Sundays the form offers
 * (YYYY-MM-DD). Returns the cleaned values ready for the door.
 */
export function checkGuestRegistration(raw: Raw, allowedDates: readonly string[]): Checked<GuestInput, GuestField> {
  const errors: FieldErrors<GuestField> = {};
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

  const visitDate = cleanOptional(raw.visit_date);
  if (visitDate === null || !allowedDates.includes(visitDate)) errors.visit_date = MESSAGES.visitDate;

  const heard = cleanOptional(raw.heard_from);
  if (heard !== null && !(HEARD_FROM_OPTIONS as readonly string[]).includes(heard)) errors.heard_from = MESSAGES.heardFrom;

  const consent = raw.consent === "yes" || raw.consent === "on";
  if (!consent) errors.consent = MESSAGES.guestConsent;

  const optIn = raw.email_opt_in === "yes" || raw.email_opt_in === "on";
  const code = (raw[INVITE_FIELD] ?? "").trim();

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { full_name: name, phone, email, visit_date: visitDate, heard_from: heard, consent, email_opt_in: optIn, invite_code: isInviteCode(code) ? code : null },
  };
}

export function checkContactMessage(raw: Raw): Checked<ContactInput, ContactField> {
  const errors: FieldErrors<ContactField> = {};
  const name = cleanOptional(raw.full_name);
  const nameError = checkName(name);
  if (nameError) errors.full_name = nameError;

  const phoneRaw = cleanOptional(raw.phone);
  let phone: string | null = null;
  if (phoneRaw !== null) {
    phone = normaliseContactPhone(phoneRaw);
    if (!phone) errors.phone = MESSAGES.contactPhoneInvalid;
  }

  const email = cleanOptional(raw.email);
  const emailError = checkEmail(email);
  if (emailError) errors.email = emailError;

  if (phoneRaw === null && email === null) errors.phone_or_email = MESSAGES.phoneOrEmail;

  const message = cleanOptional(raw.message);
  if (message === null) errors.message = MESSAGES.messageRequired;
  else if (charCount(message) > LIMITS.message) errors.message = MESSAGES.messageTooLong;

  const consent = raw.consent === "yes" || raw.consent === "on";
  if (!consent) errors.consent = MESSAGES.contactConsent;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { full_name: name, phone, email, message, consent } };
}

/** The first word of a name, for "Thank you, Priya." */
export function firstName(fullName: string): string {
  const first = fullName.trim().split(/\s+/)[0] ?? "";
  return first;
}

export type FormStatus<F extends string, S> =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors: FieldErrors<F> }
  | ({ status: "success" } & S);

export type GuestFormState = FormStatus<GuestField, { firstName: string; visitDate: string }>;
export type ContactFormState = FormStatus<ContactField, { firstName: string }>;
