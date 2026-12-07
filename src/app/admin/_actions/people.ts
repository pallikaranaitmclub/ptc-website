"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { ADMIN_MESSAGES, adminErrorMessage } from "@/lib/admin/messages";
import { refreshPublic } from "@/lib/admin/revalidate";
import { isUuid, parsePersonForm } from "@/lib/admin/validate";

/** Add or edit a person and their consent switches, then refresh the pages that show people. */
export async function savePerson(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const rawId = fd.get("id");
  const id = typeof rawId === "string" && rawId !== "" ? rawId : null;
  if (id !== null && !isUuid(id)) return failed("That person was not found. Please reload the page.");
  const parsed = parsePersonForm(fd);
  if (!parsed.ok) return failed(ADMIN_MESSAGES.checkForm, parsed.fieldErrors);
  let savedId: string;
  try {
    savedId = await gate.data.savePerson(id, parsed.value);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.people, CONTENT_TAGS.testimonials);
  revalidatePath("/admin", "layout");
  redirect(`/admin/people/${savedId}?saved=1`);
}
