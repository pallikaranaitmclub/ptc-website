"use server";

import { getCelebration } from "@/lib/content";
import { actionDeps } from "@/lib/forms/action-deps";
import type { RsvpFormState } from "@/lib/forms/celebration-fields";
import { formDataToRaw, runRsvp } from "@/lib/forms/celebration-pipeline";

/** The RSVP form. Every step is in runRsvp. */
export async function sendRsvp(_previous: RsvpFormState, formData: FormData): Promise<RsvpFormState> {
  const [deps, celebration] = await Promise.all([actionDeps("rsvp"), getCelebration()]);
  return runRsvp(formDataToRaw(formData), deps, celebration.meeting.number);
}
