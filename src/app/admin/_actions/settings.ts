"use server";

import { revalidatePath } from "next/cache";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { ADMIN_MESSAGES, adminErrorMessage } from "@/lib/admin/messages";
import { refreshPublic } from "@/lib/admin/revalidate";
import { parseSettingsForm } from "@/lib/admin/validate";

/** Save the public site settings, then refresh every page (the footer shows them too). */
export async function saveSettings(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const parsed = parseSettingsForm(fd);
  if (!parsed.ok) return failed(ADMIN_MESSAGES.checkForm, parsed.fieldErrors);
  try {
    await gate.data.saveSettings(parsed.value);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.settings);
  revalidatePath("/admin", "layout");
  return done("Saved. The website shows the new details now.");
}
