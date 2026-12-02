"use server";

import { revalidatePath } from "next/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { adminErrorMessage } from "@/lib/admin/messages";
import { isUuid } from "@/lib/admin/validate";

/** Add an admin by the user ID of an existing login. The database checks added_by = you. */
export async function addAdmin(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const raw = fd.get("user_id");
  const userId = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!isUuid(userId)) {
    return failed("Please paste the full user ID. It looks like 1a2b3c4d-1234-5678-9abc-1234567890ab.", {
      user_id: "Paste the full user ID, with the dashes.",
    });
  }
  try {
    await gate.data.addAdmin(userId);
  } catch (e) {
    const message = adminErrorMessage(e);
    return failed(message, { user_id: message });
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
