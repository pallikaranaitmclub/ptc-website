import type { DoorsBackend } from "./backend/types";
import { isDoorError } from "./backend/types";
import {
  CELEBRATION_MESSAGES,
  checkGuestbookEntry,
  checkRsvp,
  parsePartySize,
  type GuestbookField,
  type GuestbookFormState,
  type RsvpField,
  type RsvpFormState,
} from "./celebration-fields";
import { firstName, MESSAGES } from "./fields";
import { hashIp } from "./ip";
import { rsvpAlert } from "./mail";
import { formDataToRaw, fromDoorError, gate, logConversion, sendAlert, type PipelineDeps } from "./pipeline";

export { formDataToRaw };

/**
 * The RSVP and guestbook forms run the same steps as the guest form
 * (pipeline.ts): settings, Turnstile, honeypot, input checks, IP hash, then
 * the door, which applies the rate limit. An RSVP then emails one alert to
 * the club (sendAlert); a guestbook wish sends none.
 */

type Raw = Record<string, string | undefined>;

const RSVP_FIELDS: readonly RsvpField[] = ["full_name", "phone", "email", "attendee_type", "party_size", "consent"];
const RSVP_DOOR_MESSAGES: Partial<Record<RsvpField, string>> = {
  full_name: MESSAGES.nameRequired,
  phone: MESSAGES.phoneInvalid,
  email: MESSAGES.emailInvalid,
  attendee_type: CELEBRATION_MESSAGES.attendeeType,
  party_size: CELEBRATION_MESSAGES.partySize,
  consent: CELEBRATION_MESSAGES.rsvpConsent,
};

export async function runRsvp(raw: Raw, deps: PipelineDeps<DoorsBackend>, meetingNumber: number): Promise<RsvpFormState> {
  const form = "rsvp";
  const g = await gate(form, raw, deps);
  if (g.pass === false) return g.result;
  if (g.pass === "honeypot") {
    return { status: "success", firstName: firstName(raw.full_name ?? "") || "friend", partySize: parsePartySize(raw.party_size) ?? 1 };
  }
  const checked = checkRsvp(raw);
  if (!checked.ok) return { status: "error", message: MESSAGES.fixErrors, fieldErrors: checked.errors };
  const input = checked.value;
  const { runtime } = g;
  try {
    await runtime.backend.submitRsvp({
      p_gate_secret: runtime.config.gateSecret,
      p_ip_hash: hashIp(g.ip, runtime.config.ipHashSalt),
      p_meeting_number: meetingNumber,
      p_full_name: input.full_name,
      p_phone: input.phone,
      p_email: input.email,
      p_attendee_type: input.attendee_type,
      p_party_size: input.party_size,
      p_consent: input.consent,
    });
  } catch (error) {
    if (isDoorError(error) && error.code === "PT400" && error.reason === "rsvp_closed") {
      deps.log("info", "door_refused", { form, code: error.code, reason: error.reason });
      return { status: "error", message: CELEBRATION_MESSAGES.rsvpClosed, fieldErrors: {} };
    }
    return fromDoorError(form, error, RSVP_FIELDS, RSVP_DOOR_MESSAGES, deps.log);
  }
  deps.log("info", "saved", { form });
  await sendAlert(form, null, runtime, (addresses) => rsvpAlert(input, meetingNumber, deps.now, addresses), deps.log);
  await logConversion(deps, form, "rsvp");
  return { status: "success", firstName: firstName(input.full_name ?? ""), partySize: input.party_size };
}

const GUESTBOOK_FIELDS: readonly GuestbookField[] = ["display_name", "relation", "message"];
const GUESTBOOK_DOOR_MESSAGES: Partial<Record<GuestbookField, string>> = {
  display_name: MESSAGES.nameRequired,
  relation: MESSAGES.heardFrom,
  message: CELEBRATION_MESSAGES.wishTooLong,
};

export async function runGuestbookEntry(raw: Raw, deps: PipelineDeps<DoorsBackend>): Promise<GuestbookFormState> {
  const form = "guestbook";
  const g = await gate(form, raw, deps);
  if (g.pass === false) return g.result;
  if (g.pass === "honeypot") return { status: "success", firstName: firstName(raw.display_name ?? "") || "friend" };
  const checked = checkGuestbookEntry(raw);
  if (!checked.ok) return { status: "error", message: MESSAGES.fixErrors, fieldErrors: checked.errors };
  const input = checked.value;
  const { runtime } = g;
  try {
    await runtime.backend.submitGuestbookEntry({
      p_gate_secret: runtime.config.gateSecret,
      p_ip_hash: hashIp(g.ip, runtime.config.ipHashSalt),
      p_display_name: input.display_name,
      p_message: input.message,
      p_relation: input.relation,
    });
  } catch (error) {
    return fromDoorError(form, error, GUESTBOOK_FIELDS, GUESTBOOK_DOOR_MESSAGES, deps.log);
  }
  deps.log("info", "saved", { form });
  return { status: "success", firstName: firstName(input.display_name ?? "") };
}
