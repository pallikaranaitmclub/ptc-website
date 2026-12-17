import type { FormsBackend } from "./backend/types";
import { isDoorError } from "./backend/types";
import type { FormsConfig } from "./config";
import {
  checkContactMessage,
  checkGuestRegistration,
  firstName,
  HONEYPOT_FIELD,
  MESSAGES,
  TURNSTILE_FIELD,
  type ContactField,
  type ContactFormState,
  type FieldErrors,
  type GuestField,
  type GuestFormState,
} from "./fields";
import { hashIp } from "./ip";
import type { FormLogger } from "./log";
import { contactAlert, guestAlert, type MailTransport } from "./mail";
import type { TurnstileAction, TurnstileVerifier } from "./turnstile";
import { upcomingSundays } from "./visit-dates";

/**
 * The server pipeline every public form runs, in this order, failing closed:
 * settings, Turnstile, honeypot, input checks, IP hash, door (which applies
 * the rate limit), then the alert email. The constitution sets Turnstile
 * before the honeypot. Dependencies are passed in so tests can swap them.
 */

export type FormsRuntime<B extends FormsBackend = FormsBackend> =
  | {
      ok: true;
      config: FormsConfig;
      backend: B;
      /** null when mail is not set up: the alert is skipped and marked failed. */
      mail: MailTransport | null;
      verifyTurnstile: TurnstileVerifier;
    }
  | { ok: false; missing: string[]; refused?: string[] };

export type PipelineDeps<B extends FormsBackend = FormsBackend> = {
  runtime: FormsRuntime<B>;
  /** The trusted visitor IP (see ip.ts). null means none was found: the form refuses. */
  ip: string | null;
  now: Date;
  log: FormLogger;
  /**
   * Logs a saved form for the visitor stats (src/lib/visits/record.ts).
   * Missing when this visitor is not counted. Its failures never fail the form.
   */
  track?: ((kind: "guest_registration" | "contact" | "rsvp") => Promise<void>) | null;
  /**
   * Sends a guest who gave an email the welcome at once
   * (src/lib/guests/welcome.ts). Missing when guest emails are not set up.
   * It never fails or holds up the form: see WELCOME_WAIT_MS.
   */
  welcome?: ((registrationId: string) => Promise<unknown>) | null;
};

/** The longest the guest waits for the welcome email; after that the form answers and the send goes on (or the daily run retries it). */
export const WELCOME_WAIT_MS = 3_000;

type Raw = Record<string, string | undefined>;

const GUEST_FIELDS: readonly GuestField[] = ["full_name", "phone", "email", "visit_date", "heard_from", "consent"];
const CONTACT_FIELDS: readonly ContactField[] = ["full_name", "phone", "email", "message", "consent", "phone_or_email"];

export function generic<F extends string>(): { status: "error"; message: string; fieldErrors: FieldErrors<F> } {
  return { status: "error", message: MESSAGES.generic, fieldErrors: {} };
}

export type FormName = "guest_registration" | "contact_message" | "rsvp" | "guestbook";

/** The Turnstile action each form's widget is rendered with (data-action). */
export const TURNSTILE_ACTIONS: Record<FormName, TurnstileAction> = {
  guest_registration: "visit",
  contact_message: "contact",
  rsvp: "rsvp",
  guestbook: "guestbook",
};

type Gate<B extends FormsBackend> =
  | { pass: true; runtime: Extract<FormsRuntime<B>, { ok: true }>; ip: string }
  | { pass: false; result: { status: "error"; message: string; fieldErrors: FieldErrors<never> } }
  | { pass: "honeypot" };

/** Settings, trusted IP, Turnstile and honeypot: the steps every form shares. */
export async function gate<B extends FormsBackend>(form: FormName, raw: Raw, deps: PipelineDeps<B>): Promise<Gate<B>> {
  const { runtime, ip, log } = deps;
  if (!runtime.ok) {
    log("error", "form_unavailable", { form, missing: runtime.missing, refused: runtime.refused });
    return { pass: false, result: generic<never>() };
  }
  if (!ip) {
    // No trusted IP: refuse rather than put every visitor in one rate-limit bucket.
    log("error", "client_ip_missing", { form });
    return { pass: false, result: generic<never>() };
  }
  let human = false;
  try {
    human = await runtime.verifyTurnstile(raw[TURNSTILE_FIELD] ?? "", ip, TURNSTILE_ACTIONS[form]);
  } catch {
    log("warn", "turnstile_unreachable", { form });
  }
  if (!human) {
    log("info", "turnstile_failed", { form });
    return { pass: false, result: { status: "error", message: MESSAGES.turnstile, fieldErrors: {} } };
  }
  if ((raw[HONEYPOT_FIELD] ?? "").trim() !== "") {
    log("info", "honeypot", { form });
    return { pass: "honeypot" };
  }
  return { pass: true, runtime, ip };
}

/** Map a door error to what the visitor sees. Raw database text is never shown. */
export function fromDoorError<F extends string>(
  form: string,
  error: unknown,
  fields: readonly F[],
  messages: Partial<Record<F, string>>,
  log: FormLogger,
): { status: "error"; message: string; fieldErrors: FieldErrors<F> } {
  if (isDoorError(error)) {
    log(error.code === "PT400" || error.code === "PT429" ? "info" : "error", "door_refused", {
      form,
      code: error.code,
      reason: error.reason,
      detail: error.detail ?? undefined,
    });
    if (error.code === "PT429") return { status: "error", message: MESSAGES.rateLimited, fieldErrors: {} };
    if (error.code === "PT400" && error.detail && (fields as readonly string[]).includes(error.detail)) {
      const field = error.detail as F;
      return {
        status: "error",
        message: MESSAGES.fixErrors,
        fieldErrors: { [field]: messages[field] ?? MESSAGES.fixErrors } as FieldErrors<F>,
      };
    }
    return generic();
  }
  log("error", "door_failed", { form, reason: error instanceof Error ? error.name : "unknown" });
  return generic();
}

/**
 * Sends the alert email, then records whether it went. RSVPs have no
 * alert_status column, so for them (id null) the result is only logged.
 */
export async function sendAlert<B extends FormsBackend>(
  form: "guest_registration" | "contact_message" | "rsvp",
  id: string | null,
  runtime: Extract<FormsRuntime<B>, { ok: true }>,
  build: (addresses: { from: string; to: string }) => Parameters<MailTransport["send"]>[0],
  log: FormLogger,
): Promise<void> {
  let status: "sent" | "failed" = "failed";
  const { mail, config } = runtime;
  if (mail && config.alertFrom && config.alertTo) {
    try {
      await mail.send(build({ from: config.alertFrom, to: config.alertTo }));
      status = "sent";
    } catch (error) {
      log("warn", "alert_failed", { form, reason: error instanceof Error ? error.name : "unknown" });
    }
  } else {
    log("warn", "alert_skipped", { form, reason: "mail_not_configured" });
  }
  if (form === "rsvp" || id === null) return;
  try {
    await runtime.backend.markAlertStatus({ p_gate_secret: config.gateSecret, p_form: form, p_id: id, p_status: status });
  } catch (error) {
    log("error", "mark_alert_failed", { form, code: isDoorError(error) ? error.code : "unknown" });
  }
}

const GUEST_DOOR_MESSAGES: Partial<Record<GuestField, string>> = {
  full_name: MESSAGES.nameRequired,
  phone: MESSAGES.phoneInvalid,
  email: MESSAGES.emailInvalid,
  visit_date: MESSAGES.visitDate,
  heard_from: MESSAGES.heardFrom,
  consent: MESSAGES.guestConsent,
};

export async function runGuestRegistration(raw: Raw, deps: PipelineDeps, meetingStart: string): Promise<GuestFormState> {
  const form = "guest_registration";
  const g = await gate(form, raw, deps);
  if (g.pass === false) return g.result;
  const allowed = upcomingSundays(deps.now, meetingStart);
  if (g.pass === "honeypot") {
    // Look like a success to the bot; save and send nothing.
    return { status: "success", firstName: firstName(raw.full_name ?? "") || "friend", visitDate: allowed[0] };
  }
  const checked = checkGuestRegistration(raw, allowed);
  if (!checked.ok) return { status: "error", message: MESSAGES.fixErrors, fieldErrors: checked.errors };
  const input = checked.value;
  const { runtime } = g;
  const { log } = deps;
  let id: string;
  try {
    const ipHash = hashIp(g.ip, runtime.config.ipHashSalt);
    id = await runtime.backend.submitGuestRegistration({
      p_gate_secret: runtime.config.gateSecret,
      p_ip_hash: ipHash,
      p_full_name: input.full_name,
      p_phone: input.phone,
      p_email: input.email,
      p_visit_date: input.visit_date,
      p_heard_from: input.heard_from,
      p_consent: input.consent,
      // Sent only when used: until migration 20261220090000 is applied, the
      // old door (without these two) must still match the call.
      ...(input.invite_code ? { p_invite_code: input.invite_code } : {}),
      ...(input.email_opt_in ? { p_email_opt_in: true } : {}),
    });
  } catch (error) {
    return fromDoorError(form, error, GUEST_FIELDS, GUEST_DOOR_MESSAGES, log);
  }
  log("info", "saved", { form });
  await sendAlert(form, id, runtime, (addresses) => guestAlert(input, deps.now, addresses), log);
  if (input.email) await sendWelcome(deps, id);
  await logConversion(deps, form, "guest_registration");
  return { status: "success", firstName: firstName(input.full_name ?? ""), visitDate: input.visit_date ?? "" };
}

const CONTACT_DOOR_MESSAGES: Partial<Record<ContactField, string>> = {
  full_name: MESSAGES.nameRequired,
  phone: MESSAGES.contactPhoneInvalid,
  email: MESSAGES.emailInvalid,
  message: MESSAGES.messageRequired,
  consent: MESSAGES.contactConsent,
  phone_or_email: MESSAGES.phoneOrEmail,
};

export async function runContactMessage(raw: Raw, deps: PipelineDeps): Promise<ContactFormState> {
  const form = "contact_message";
  const g = await gate(form, raw, deps);
  if (g.pass === false) return g.result;
  if (g.pass === "honeypot") return { status: "success", firstName: firstName(raw.full_name ?? "") };
  const checked = checkContactMessage(raw);
  if (!checked.ok) return { status: "error", message: MESSAGES.fixErrors, fieldErrors: checked.errors };
  const input = checked.value;
  const { runtime } = g;
  const { log } = deps;
  let id: string;
  try {
    const ipHash = hashIp(g.ip, runtime.config.ipHashSalt);
    id = await runtime.backend.submitContactMessage({
      p_gate_secret: runtime.config.gateSecret,
      p_ip_hash: ipHash,
      p_full_name: input.full_name,
      p_email: input.email,
      p_phone: input.phone,
      p_message: input.message,
      p_consent: input.consent,
    });
  } catch (error) {
    return fromDoorError(form, error, CONTACT_FIELDS, CONTACT_DOOR_MESSAGES, log);
  }
  log("info", "saved", { form });
  await sendAlert(form, id, runtime, (addresses) => contactAlert(input, deps.now, addresses), log);
  await logConversion(deps, form, "contact");
  return { status: "success", firstName: firstName(input.full_name ?? "") };
}

/** The welcome at once. A failure or a slow send is logged by code and never reaches the guest. */
async function sendWelcome(deps: PipelineDeps<FormsBackend>, id: string): Promise<void> {
  if (!deps.welcome) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<"slow">((resolve) => {
    timer = setTimeout(() => resolve("slow"), WELCOME_WAIT_MS);
  });
  try {
    const sending = deps.welcome(id).catch((error: unknown) => {
      deps.log("warn", "welcome_failed", { form: "guest_registration", code: isDoorError(error) ? error.code : error instanceof Error ? error.name : "unknown" });
    });
    if ((await Promise.race([sending, slow])) === "slow") deps.log("warn", "welcome_slow", { form: "guest_registration" });
  } catch (error) {
    deps.log("warn", "welcome_failed", { form: "guest_registration", code: error instanceof Error ? error.name : "unknown" });
  } finally {
    clearTimeout(timer);
  }
}

/** Logs the conversion for the visitor stats. A failure is logged and never reaches the visitor. */
export async function logConversion(deps: PipelineDeps<FormsBackend>, form: FormName, kind: "guest_registration" | "contact" | "rsvp"): Promise<void> {
  if (!deps.track) return;
  try {
    await deps.track(kind);
  } catch (error) {
    deps.log("warn", "conversion_failed", { form, code: isDoorError(error) ? error.code : "unknown" });
  }
}

/** FormData to plain strings (files and repeated keys are ignored). */
export function formDataToRaw(formData: FormData): Raw {
  const raw: Raw = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !(key in raw)) raw[key] = value;
  }
  return raw;
}
