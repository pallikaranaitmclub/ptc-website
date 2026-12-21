import { isRoomError } from "@/lib/feedback/types";
import { ROOM_MESSAGES } from "@/lib/feedback/messages";
import { checkEmail, checkName, cleanOptional, HEARD_FROM_OPTIONS, HONEYPOT_FIELD, MESSAGES, normaliseIndianMobile, TURNSTILE_FIELD } from "@/lib/forms/fields";
import { hashIp } from "@/lib/forms/ip";
import type { FormLogger } from "@/lib/forms/log";
import type { TurnstileVerifier } from "@/lib/forms/turnstile";
import { checkInMessage } from "./logic";
import { DAY_MESSAGES, dayErrorMessage } from "./messages";
import type { CheckInOutcome, DayGateDoors, DaySessionDoors, GuestCheckInInput } from "./types";

/**
 * The steps behind the Check in tab of /m/<code>. A signed-in member checks in
 * with one tap through their own door. A guest checks in through the server
 * with the forms gate secret, and every guest check-in passes Turnstile (no
 * cookie skips it here), the honeypot, the input checks and the IP hash; the
 * door applies the hourly rate limit (CONSTITUTION 2).
 */

type Raw = Record<string, string | undefined>;

export type CheckInDeps = {
  gate: { ok: true; gateSecret: string; ipHashSalt: string; verifyTurnstile: TurnstileVerifier; doors: DayGateDoors } | { ok: false };
  /** The signed-in member's own doors, or null for a guest. */
  member: DaySessionDoors | null;
  ip: string | null;
  log: FormLogger;
};

export type GuestCheckInField = "full_name" | "phone" | "email" | "heard_from" | "consent";

export type CheckInState = {
  status: "idle" | "ok" | "error";
  message: string;
  fieldErrors: Partial<Record<GuestCheckInField, string>>;
  outcome?: CheckInOutcome;
  /** A member's check-in time (UTC ISO), shown in India time. */
  checkedInAt?: string;
};

const fail = (message: string, fieldErrors: CheckInState["fieldErrors"] = {}): CheckInState => ({ status: "error", message, fieldErrors });

const DOOR_FIELDS: Record<string, GuestCheckInField> = { full_name: "full_name", phone: "phone", email: "email", heard_from: "heard_from", consent: "consent" };

function refused(form: string, error: unknown, log: FormLogger): CheckInState {
  if (isRoomError(error)) {
    const expected = ["invalid_input", "rate_limited", "check_in_closed", "room_not_found", "signed_out", "not_a_member"].includes(error.reason);
    log(expected ? "info" : "error", "door_refused", { form, reason: error.reason, detail: error.detail ?? undefined });
    if (error.reason === "rate_limited") return fail(MESSAGES.rateLimited);
    const message = dayErrorMessage(error);
    const field = error.reason === "invalid_input" && error.detail ? DOOR_FIELDS[error.detail] : undefined;
    return field ? fail(message, { [field]: message }) : fail(message);
  }
  log("error", "door_failed", { form });
  return fail(ROOM_MESSAGES.unavailable);
}

/** The guest form's fields, cleaned; or the message on each bad one. */
export function checkGuestCheckIn(raw: Raw): { ok: true; value: GuestCheckInInput } | { ok: false; errors: CheckInState["fieldErrors"] } {
  const errors: CheckInState["fieldErrors"] = {};
  const name = cleanOptional(raw.full_name);
  const nameError = checkName(name);
  if (nameError) errors.full_name = nameError;

  const phoneRaw = cleanOptional(raw.phone);
  const phone = phoneRaw === null ? null : normaliseIndianMobile(phoneRaw);
  if (phoneRaw === null) errors.phone = MESSAGES.phoneRequired;
  else if (!phone) errors.phone = MESSAGES.phoneInvalid;

  const email = cleanOptional(raw.email);
  const emailError = checkEmail(email);
  if (emailError) errors.email = emailError;

  const heard = cleanOptional(raw.heard_from);
  if (heard !== null && !(HEARD_FROM_OPTIONS as readonly string[]).includes(heard)) errors.heard_from = MESSAGES.heardFrom;

  const consent = raw.consent === "yes" || raw.consent === "on";
  if (!consent) errors.consent = MESSAGES.guestConsent;
  const emailOptIn = raw.email_opt_in === "yes" || raw.email_opt_in === "on";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { fullName: name!, phone: phone!, email, heardFrom: heard, consent, emailOptIn } };
}

export async function guestCheckIn(code: string, raw: Raw, deps: CheckInDeps): Promise<CheckInState> {
  const form = "room_check_in";
  const { gate, ip, log } = deps;
  if (!gate.ok) {
    log("error", "form_unavailable", { form });
    return fail(ROOM_MESSAGES.unavailable);
  }
  if (!ip) {
    log("error", "client_ip_missing", { form });
    return fail(ROOM_MESSAGES.unavailable);
  }
  let human = false;
  try {
    human = await gate.verifyTurnstile(raw[TURNSTILE_FIELD] ?? "", ip, "room");
  } catch {
    log("warn", "turnstile_unreachable", { form });
  }
  if (!human) {
    log("info", "turnstile_failed", { form });
    return fail(MESSAGES.turnstile);
  }
  if ((raw[HONEYPOT_FIELD] ?? "").trim() !== "") {
    log("info", "honeypot", { form });
    return { status: "ok", message: DAY_MESSAGES.checkedIn, fieldErrors: {} };
  }
  const checked = checkGuestCheckIn(raw);
  if (!checked.ok) return fail(MESSAGES.fixErrors, checked.errors);
  let outcome: CheckInOutcome;
  try {
    outcome = await gate.doors.roomGuestCheckIn({ gateSecret: gate.gateSecret, ipHash: hashIp(ip, gate.ipHashSalt), code, ...checked.value });
  } catch (error) {
    return refused(form, error, log);
  }
  log("info", "saved", { form, outcome });
  return { status: "ok", outcome, message: checkInMessage(outcome, checked.value.fullName), fieldErrors: {} };
}

export async function memberCheckIn(code: string, deps: CheckInDeps): Promise<CheckInState> {
  const form = "room_member_check_in";
  if (!deps.member) return fail(ROOM_MESSAGES.unavailable);
  try {
    const r = await deps.member.memberCheckIn(code);
    return { status: "ok", checkedInAt: r.checkedInAt, message: r.already ? DAY_MESSAGES.alreadyIn : DAY_MESSAGES.checkedIn, fieldErrors: {} };
  } catch (error) {
    return refused(form, error, deps.log);
  }
}
