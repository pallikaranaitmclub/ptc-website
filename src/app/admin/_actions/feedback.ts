"use server";

import { revalidatePath } from "next/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { adminErrorMessage } from "@/lib/admin/messages";
import { isUuid } from "@/lib/admin/validate";

/** The Feedback screen: admins remove a slip or a rating for good (the database audits each delete). */

function idOf(fd: FormData): string | null {
  const id = fd.get("id");
  return typeof id === "string" && isUuid(id) ? id : null;
}

async function remove(fd: FormData, what: "slip" | "rating"): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id) return failed(`That ${what} was not found. Please reload the page.`);
  try {
    await (what === "slip" ? gate.data.deleteFeedbackSlip(id) : gate.data.deleteMeetingRating(id));
    revalidatePath("/admin/feedback");
    return done(`Deleted. The ${what} is gone.`);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
}

export async function deleteFeedbackSlip(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  return remove(fd, "slip");
}

export async function deleteMeetingRating(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  return remove(fd, "rating");
}
