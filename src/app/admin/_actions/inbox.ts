"use server";

import { revalidatePath } from "next/cache";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { adminErrorMessage } from "@/lib/admin/messages";
import { refreshPublic } from "@/lib/admin/revalidate";
import { isUuid } from "@/lib/admin/validate";
import type { GuestbookStatus } from "@/lib/admin/types";

/** Guest registrations, contact messages and guestbook wishes. Each action checks the admin first. */

function idOf(fd: FormData): string | null {
  const id = fd.get("id");
  return typeof id === "string" && isUuid(id) ? id : null;
}

const handledValue = (fd: FormData) => fd.get("handled") === "true";

export async function setGuestHandled(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id) return failed("That guest was not found. Please reload the page.");
  try {
    const handled = handledValue(fd);
    await gate.data.setGuestHandled(id, handled);
    revalidatePath("/admin", "layout");
    return done(handled ? "Marked as followed up." : "Marked as new again.");
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
}

/** Removes a guest registration for good, for example a test entry or a duplicate. */
export async function deleteGuest(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id) return failed("That guest was not found. Please reload the page.");
  try {
    await gate.data.deleteGuest(id);
    revalidatePath("/admin", "layout");
    return done("Deleted. The registration is gone.");
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
}

export async function setMessageHandled(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id) return failed("That message was not found. Please reload the page.");
  try {
    const handled = handledValue(fd);
    await gate.data.setMessageHandled(id, handled);
    revalidatePath("/admin", "layout");
    return done(handled ? "Marked as answered." : "Marked as new again.");
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
}

const STATUS_DONE: Record<GuestbookStatus, string> = {
  approved: "is approved. It is now on the guestbook page.",
  rejected: "is rejected. It will not be shown on the website.",
  pending: "is back in the list waiting for approval.",
};

/** Approve, reject, or undo (back to pending). Approving refreshes the guestbook and /100 at once. */
export async function setWishStatus(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  const status = fd.get("status");
  if (!id || (status !== "approved" && status !== "rejected" && status !== "pending")) {
    return failed("That wish was not found. Please reload the page.");
  }
  try {
    const wish = await gate.data.setWishStatus(id, status);
    refreshPublic(CONTENT_TAGS.guestbook);
    revalidatePath("/admin", "layout");
    const label = `The wish from ${wish.displayName}`;
    return done(`${label} ${STATUS_DONE[status]}`, status === "pending" ? {} : { undo: { id, status: "pending", label } });
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
}
