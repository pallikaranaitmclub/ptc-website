"use server";

import { actionDeps } from "@/lib/forms/action-deps";
import type { GuestbookFormState } from "@/lib/forms/celebration-fields";
import { formDataToRaw, runGuestbookEntry } from "@/lib/forms/celebration-pipeline";

/** The guestbook form. Every step is in runGuestbookEntry. */
export async function sendWish(_previous: GuestbookFormState, formData: FormData): Promise<GuestbookFormState> {
  return runGuestbookEntry(formDataToRaw(formData), await actionDeps("guestbook"));
}
