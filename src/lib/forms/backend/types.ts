/**
 * The write doors as the app sees them. Two adapters implement this:
 * supabase.ts (the real doors through PostgREST) and fake.ts (in memory,
 * for tests only). Parameter names and error codes follow
 * supabase/migrations/20261202090300_write_doors.sql.
 */

export type GuestRegistrationArgs = {
  p_gate_secret: string;
  p_ip_hash: string;
  p_full_name: string | null;
  p_phone: string | null;
  p_email: string | null;
  /** YYYY-MM-DD */
  p_visit_date: string | null;
  p_heard_from: string | null;
  p_consent: boolean | null;
};

export type ContactMessageArgs = {
  p_gate_secret: string;
  p_ip_hash: string;
  p_full_name: string | null;
  p_email: string | null;
  p_phone: string | null;
  p_message: string | null;
  p_consent: boolean | null;
};

export type AlertForm = "guest_registration" | "contact_message";
export type AlertStatus = "sent" | "failed";

export type MarkAlertArgs = {
  p_gate_secret: string;
  p_form: AlertForm;
  p_id: string;
  p_status: AlertStatus;
};

export interface FormsBackend {
  /** Returns the new row id. Throws DoorError. */
  submitGuestRegistration(args: GuestRegistrationArgs): Promise<string>;
  submitContactMessage(args: ContactMessageArgs): Promise<string>;
  /** True if the row exists. */
  markAlertStatus(args: MarkAlertArgs): Promise<boolean>;
}

/** PT403 gate, PT400 input, PT429 rate limit; UNKNOWN for anything else (network, PostgREST). */
export type DoorErrorCode = "PT400" | "PT403" | "PT429" | "UNKNOWN";

export class DoorError extends Error {
  constructor(
    public readonly code: DoorErrorCode,
    /** e.g. invalid_input, gate_rejected, rate_limited */
    public readonly reason: string,
    /** For PT400: the field name, e.g. phone or phone_or_email. */
    public readonly detail: string | null = null,
  ) {
    super(`${code} ${reason}${detail ? ` (${detail})` : ""}`);
    this.name = "DoorError";
  }
}

/**
 * True for a DoorError. Checks the shape, not instanceof: the server can
 * load this module more than once (startup check and each action bundle).
 */
export function isDoorError(error: unknown): error is DoorError {
  if (typeof error !== "object" || error === null) return false;
  const e = error as { name?: unknown; code?: unknown; reason?: unknown };
  return e.name === "DoorError" && typeof e.code === "string" && typeof e.reason === "string";
}
