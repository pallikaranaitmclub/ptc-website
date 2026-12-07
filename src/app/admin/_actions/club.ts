"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { ADMIN_MESSAGES, adminErrorMessage } from "@/lib/admin/messages";
import { refreshPublic } from "@/lib/admin/revalidate";
import { utcToIndia } from "@/lib/admin/times";
import type { AdminData } from "@/lib/admin/types";
import { isUuid, movedOrder, parseAwardForm, parseFaqForm, parseMilestoneForm, parseOfficerForm, parseTestimonialForm } from "@/lib/admin/validate";

/**
 * Awards, journey milestones, FAQs, testimonials and ExCom officers. Every
 * action checks the admin first (adminGate), then the form, then saves through
 * the admin's own session (RLS decides), then refreshes the public pages that
 * show the change (refreshPublic) and the admin pages.
 */

function idOf(fd: FormData, name = "id"): string | null {
  const v = fd.get(name);
  return typeof v === "string" && isUuid(v) ? v : null;
}

/** The id for an edit, null for a new row, or false when it is not a valid id. */
function editId(fd: FormData): string | null | false {
  const raw = fd.get("id");
  if (typeof raw !== "string" || raw === "") return null;
  return isUuid(raw) ? raw : false;
}

const NOT_FOUND = "That item was not found. Please reload the page.";
const NO_MEETING = "No meeting has that number. Check the number on the Meetings page.";

/** The meeting with this number, or null. */
async function meetingByNumber(data: AdminData, number: number) {
  return (await data.listMeetings()).find((m) => m.number === number) ?? null;
}

function refreshAdmin(): void {
  revalidatePath("/admin", "layout");
}

// Awards -----------------------------------------------------------------------

/** Add or edit an award. From a meeting's page it goes back there; the award shows on /wall-of-fame and the recap. */
export async function saveAward(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = editId(fd);
  if (id === false) return failed(NOT_FOUND);
  const parsed = parseAwardForm(fd);
  if (!parsed.ok) return failed(ADMIN_MESSAGES.checkForm, parsed.fieldErrors);
  const form = parsed.value;
  let savedId: string;
  let meetingId: string | null = null;
  try {
    let awardedOn = form.awardedOn;
    if (form.meetingNumber !== null) {
      const meeting = await meetingByNumber(gate.data, form.meetingNumber);
      if (!meeting) return failed(ADMIN_MESSAGES.checkForm, { meeting_number: NO_MEETING });
      meetingId = meeting.id;
      awardedOn ??= utcToIndia(meeting.startsAt).date;
    }
    savedId = await gate.data.saveAward(id, {
      personId: form.personId,
      meetingId,
      category: form.category,
      title: form.title,
      awardedOn: awardedOn!,
      published: form.published,
    });
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.awards);
  refreshAdmin();
  if (fd.get("from") === "meeting" && meetingId) redirect(`/admin/meetings/${meetingId}?award=saved#awards`);
  redirect(`/admin/awards/${savedId}?saved=1`);
}

export async function deleteAward(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id) return failed(NOT_FOUND);
  try {
    await gate.data.deleteAward(id);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.awards);
  refreshAdmin();
  redirect("/admin/awards?deleted=1");
}

// Journey ----------------------------------------------------------------------

export async function saveMilestone(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = editId(fd);
  if (id === false) return failed(NOT_FOUND);
  const parsed = parseMilestoneForm(fd);
  if (!parsed.ok) return failed(ADMIN_MESSAGES.checkForm, parsed.fieldErrors);
  const { meetingNumber, ...rest } = parsed.value;
  let savedId: string;
  try {
    let meetingId: string | null = null;
    if (meetingNumber !== null) {
      const meeting = await meetingByNumber(gate.data, meetingNumber);
      if (!meeting) return failed(ADMIN_MESSAGES.checkForm, { meeting_number: NO_MEETING });
      meetingId = meeting.id;
    }
    savedId = await gate.data.saveMilestone(id, { ...rest, meetingId });
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.milestones);
  refreshAdmin();
  redirect(`/admin/journey/${savedId}?saved=1`);
}

export async function deleteMilestone(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id) return failed(NOT_FOUND);
  try {
    await gate.data.deleteMilestone(id);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.milestones);
  refreshAdmin();
  redirect("/admin/journey?deleted=1");
}

// FAQs -------------------------------------------------------------------------

export async function saveFaq(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = editId(fd);
  if (id === false) return failed(NOT_FOUND);
  const parsed = parseFaqForm(fd);
  if (!parsed.ok) return failed(ADMIN_MESSAGES.checkForm, parsed.fieldErrors);
  let savedId: string;
  try {
    savedId = await gate.data.saveFaq(id, parsed.value);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.faqs);
  refreshAdmin();
  redirect(`/admin/faqs/${savedId}?saved=1`);
}

export async function deleteFaq(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id) return failed(NOT_FOUND);
  try {
    await gate.data.deleteFaq(id);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.faqs);
  refreshAdmin();
  redirect("/admin/faqs?deleted=1");
}

export async function moveFaq(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id) return failed(NOT_FOUND);
  try {
    const order = movedOrder(
      (await gate.data.listFaqs()).map((f) => f.id),
      id,
      String(fd.get("direction")),
    );
    if (!order) return failed("That question cannot move further.");
    await gate.data.setFaqOrder(order);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.faqs);
  refreshAdmin();
  return done("Moved. The website shows the new order.");
}

// Testimonials -----------------------------------------------------------------

export async function saveTestimonial(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = editId(fd);
  if (id === false) return failed(NOT_FOUND);
  const parsed = parseTestimonialForm(fd);
  if (!parsed.ok) return failed(ADMIN_MESSAGES.checkForm, parsed.fieldErrors);
  let savedId: string;
  try {
    savedId = await gate.data.saveTestimonial(id, parsed.value);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.testimonials);
  refreshAdmin();
  redirect(`/admin/testimonials/${savedId}?saved=1`);
}

export async function deleteTestimonial(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id) return failed(NOT_FOUND);
  try {
    await gate.data.deleteTestimonial(id);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.testimonials);
  refreshAdmin();
  redirect("/admin/testimonials?deleted=1");
}

export async function moveTestimonial(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id) return failed(NOT_FOUND);
  try {
    const order = movedOrder(
      (await gate.data.listTestimonials()).map((t) => t.id),
      id,
      String(fd.get("direction")),
    );
    if (!order) return failed("That quote cannot move further.");
    await gate.data.setTestimonialOrder(order);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.testimonials);
  refreshAdmin();
  return done("Moved. The website shows the new order.");
}

// ExCom ------------------------------------------------------------------------

export async function saveOfficer(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = editId(fd);
  if (id === false) return failed(NOT_FOUND);
  const parsed = parseOfficerForm(fd);
  if (!parsed.ok) return failed(ADMIN_MESSAGES.checkForm, parsed.fieldErrors);
  let savedId: string;
  try {
    savedId = await gate.data.saveOfficer(id, parsed.value);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.excom);
  refreshAdmin();
  redirect(`/admin/excom/${savedId}?saved=1`);
}

export async function deleteOfficer(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id) return failed(NOT_FOUND);
  try {
    await gate.data.deleteOfficer(id);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.excom);
  refreshAdmin();
  redirect("/admin/excom?deleted=1");
}
