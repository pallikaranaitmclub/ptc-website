"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { discardPersonUpload, isFieldProblem, savePersonChoice } from "@/lib/admin/media-flows";
import { parsePersonPhoto } from "@/lib/admin/media-forms";
import { ADMIN_MESSAGES, T360_NAME_TAKEN, adminErrorMessage } from "@/lib/admin/messages";
import { refreshPublic } from "@/lib/admin/revalidate";
import { isAdminError } from "@/lib/admin/types";
import { isUuid, parsePersonForm } from "@/lib/admin/validate";

/**
 * Add or edit a person, their consent switches and their photo (a file the
 * browser already uploaded to private-media, or Remove), then refresh the
 * pages that show people. The photo moves between the buckets in the order
 * the database requires (savePersonChoice in src/lib/admin/media-flows.ts).
 */
export async function savePerson(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const photo = parsePersonPhoto(fd);
  // A photo the browser already uploaded for a Save that stops here is not kept.
  const stop = async (state: AdminActionState): Promise<AdminActionState> => {
    await discardPersonUpload(gate.data, photo.newName).catch(() => {});
    return state;
  };
  const rawId = fd.get("id");
  const id = typeof rawId === "string" && rawId !== "" ? rawId : null;
  if (id !== null && !isUuid(id)) return stop(failed("That person was not found. Please reload the page."));
  const parsed = parsePersonForm(fd);
  if (!parsed.ok) return stop(failed(ADMIN_MESSAGES.checkForm, parsed.fieldErrors));
  let savedId: string;
  try {
    ({ id: savedId } = await savePersonChoice(gate.data, id, parsed.value, photo));
  } catch (e) {
    refreshPublic(CONTENT_TAGS.people, CONTENT_TAGS.testimonials);
    if (isFieldProblem(e)) return failed(ADMIN_MESSAGES.checkForm, { [e.field]: e.message });
    // people.t360_name is unique (ignoring case and extra spaces): say so on the field
    if (isAdminError(e) && e.code === "duplicate" && e.detail === "t360_name") return failed(ADMIN_MESSAGES.checkForm, { t360_name: T360_NAME_TAKEN });
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.people, CONTENT_TAGS.testimonials);
  revalidatePath("/admin", "layout");
  redirect(`/admin/people/${savedId}?saved=1`);
}
