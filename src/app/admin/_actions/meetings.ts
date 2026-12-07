"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { ADMIN_MESSAGES, adminErrorMessage } from "@/lib/admin/messages";
import { refreshPublic } from "@/lib/admin/revalidate";
import { isUuid, parseLeaderForm, parseMeetingForm } from "@/lib/admin/validate";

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

/**
 * Add a new leader from a meeting's screen without leaving it: a person of
 * kind guest of honour with every consent switch off (so nothing about them
 * is public until an admin turns "Show this person on the website" on in
 * People), listed last among the meeting's chief guests, without a message.
 */
export async function addLeader(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const parsed = parseLeaderForm(fd);
  if (!parsed.ok) return failed(ADMIN_MESSAGES.checkForm, parsed.fieldErrors);
  const { meetingId, fullName, roleLabel } = parsed.value;
  let personId: string;
  try {
    if (!(await gate.data.getMeeting(meetingId))) return failed("That meeting was not found. Please reload the page.");
    const guests = await gate.data.listMeetingGuests(meetingId);
    personId = await gate.data.savePerson(null, {
      fullName,
      kind: "guest_of_honour",
      bio: null,
      phone: null,
      email: null,
      consentProfile: false,
      consentPhoto: false,
      consentPhone: false,
      consentEmail: false,
    });
    await gate.data.setMeetingGuests(meetingId, [...guests, { personId, roleLabel, message: null }]);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.meetings);
  revalidatePath("/admin", "layout");
  redirect(`/admin/meetings/${meetingId}?leader=${personId}#guests`);
}
