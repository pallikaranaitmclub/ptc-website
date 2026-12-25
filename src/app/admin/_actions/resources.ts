"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { ADMIN_MESSAGES, adminErrorMessage } from "@/lib/admin/messages";
import { isUuid, movedOrder, parseResourceForm } from "@/lib/admin/validate";

/**
 * Club resources (links on the members' page /members/resources). That page
 * reads the database on every visit, so only the admin pages need a refresh.
 */

const NOT_FOUND = "That item was not found. Please reload the page.";

function idOf(fd: FormData): string | null {
  const v = fd.get("id");
  return typeof v === "string" && isUuid(v) ? v : null;
}

const refresh = () => revalidatePath("/admin", "layout");

export async function saveResource(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id && fd.get("id")) return failed(NOT_FOUND);
  const parsed = parseResourceForm(fd);
  if (!parsed.ok) return failed(ADMIN_MESSAGES.checkForm, parsed.fieldErrors);
  let savedId: string;
  try {
    savedId = await gate.data.saveResource(id, parsed.value);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refresh();
  redirect(`/admin/resources/${savedId}?saved=1`);
}

export async function deleteResource(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id) return failed(NOT_FOUND);
  try {
    await gate.data.deleteResource(id);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refresh();
  redirect("/admin/resources?deleted=1");
}

/** Up or down inside its own group. */
export async function moveResource(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id) return failed(NOT_FOUND);
  try {
    const all = await gate.data.listResources();
    const category = all.find((r) => r.id === id)?.category;
    const order = movedOrder(
      all.filter((r) => r.category === category).map((r) => r.id),
      id,
      String(fd.get("direction")),
    );
    if (!order) return failed("That resource cannot move further.");
    await gate.data.setResourceOrder(order);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refresh();
  return done("Moved.");
}
