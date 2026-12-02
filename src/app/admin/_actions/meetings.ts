"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { ADMIN_MESSAGES, adminErrorMessage } from "@/lib/admin/messages";
import { refreshPublic } from "@/lib/admin/revalidate";
import { isUuid, parseMeetingForm } from "@/lib/admin/validate";

/** Add or edit a meeting and its chief guests, then refresh the home page and /100. */
export async function saveMeeting(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const rawId = fd.get("id");
  const id = typeof rawId === "string" && rawId !== "" ? rawId : null;
  if (id !== null && !isUuid(id)) return failed("That meeting was not found. Please reload the page.");
  const parsed = parseMeetingForm(fd);
  if (!parsed.ok) return failed(ADMIN_MESSAGES.checkForm, parsed.fieldErrors);
  let savedId: string;
  try {
    savedId = await gate.data.saveMeeting(id, parsed.value.meeting);
    await gate.data.setMeetingGuests(savedId, parsed.value.guests);
  } catch (e) {
    const message = adminErrorMessage(e);
    return failed(message, /number/.test(message) ? { number: message } : {});
  } finally {
    refreshPublic(CONTENT_TAGS.meetings);
    revalidatePath("/admin", "layout");
  }
  redirect(`/admin/meetings/${savedId}?saved=${parsed.value.meeting.status}`);
}
