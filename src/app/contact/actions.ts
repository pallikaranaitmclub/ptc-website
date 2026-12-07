"use server";

import { actionDeps } from "@/lib/forms/action-deps";
import type { ContactFormState } from "@/lib/forms/fields";
import { formDataToRaw, runContactMessage } from "@/lib/forms/pipeline";

/** The contact form. Every step is in runContactMessage. */
export async function sendContactMessage(_previous: ContactFormState, formData: FormData): Promise<ContactFormState> {
  return runContactMessage(formDataToRaw(formData), await actionDeps("contact_message"));
}
