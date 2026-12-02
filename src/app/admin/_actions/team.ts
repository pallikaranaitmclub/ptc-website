"use server";

import { revalidatePath } from "next/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { ADMIN_MESSAGES, adminErrorMessage } from "@/lib/admin/messages";
import { isEmail, isUuid } from "@/lib/admin/validate";

/**
 * Add an admin by the email of a confirmed login. The database function finds
 * the login, records added_by = you, and says only "no confirmed account" when
 * there is none (the same for an unknown email), so no user ID is ever shown.
 */
export async function addAdmin(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const raw = fd.get("email");
  const email = typeof raw === "string" ? raw.trim() : "";
  if (!isEmail(email)) return failed(ADMIN_MESSAGES.checkForm, { email: ADMIN_MESSAGES.enterEmail });
  try {
    await gate.data.addAdminByEmail(email);
  } catch (e) {
    const message = adminErrorMessage(e);
    return failed(message, { email: message });
  }
  revalidatePath("/admin", "layout");
  return done("Added. They can now sign in and use the admin pages.");
}

/** Remove an admin. The database refuses to remove the last one. */
export async function removeAdmin(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const raw = fd.get("user_id");
  const userId = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!isUuid(userId)) return failed("That admin was not found. Please reload the page.");
  try {
    await gate.data.removeAdmin(userId);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  revalidatePath("/admin", "layout");
  return done(userId === gate.user.id ? "You removed yourself. You can no longer use the admin pages." : "Removed. That person is no longer an admin.");
}
