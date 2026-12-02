"use server";

import { getSiteSettings } from "@/lib/content";
import { actionDeps } from "@/lib/forms/action-deps";
import type { GuestFormState } from "@/lib/forms/fields";
import { formDataToRaw, runGuestRegistration } from "@/lib/forms/pipeline";

/** The guest registration form. Every step is in runGuestRegistration. */
export async function registerGuest(_previous: GuestFormState, formData: FormData): Promise<GuestFormState> {
  const [deps, settings] = await Promise.all([actionDeps("guest_registration"), getSiteSettings()]);
  return runGuestRegistration(formDataToRaw(formData), deps, settings.schedule.startTime);
}
