"use server";

import { revalidatePath } from "next/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { adminErrorMessage } from "@/lib/admin/messages";
import { isUuid } from "@/lib/admin/validate";
import { formatCalendarDate } from "@/lib/datetime";
import { indiaDate } from "@/lib/forms/visit-dates";
import { GUEST_STAGES, type GuestStage } from "@/lib/guests/planner";
import { GUEST_STAGE_LABELS } from "@/lib/guests/stages";
import { serverNow } from "@/lib/test-clock";

/** Guest follow-up on the admin screens (spec "Guest invites and follow-up"). Each action checks the admin first. */

const isStage = (v: unknown): v is GuestStage => typeof v === "string" && (GUEST_STAGES as readonly string[]).includes(v);

/** A real calendar date (YYYY-MM-DD), not more than 60 days after today in India. */
function stageDate(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return null;
  const latest = new Date(Date.parse(`${indiaDate(serverNow())}T00:00:00Z`) + 60 * 86_400_000).toISOString().slice(0, 10);
  return v <= latest && v >= "2020-01-01" ? v : null;
}

/** Registered, Came, Came again or Joined, with the day it happened. Audited by the table's trigger. */
export async function setGuestStage(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = fd.get("id");
  const stage = fd.get("stage");
  if (typeof id !== "string" || !isUuid(id)) return failed("That guest was not found. Please reload the page.");
  if (!isStage(stage)) return failed("Choose Registered, Came, Came again or Joined.");
  const date = stage === "registered" ? "" : stageDate(fd.get("date"));
  if (date === null) return failed("Please give the date as day, month and year (not more than two months ahead).");
  try {
    await gate.data.setGuestStage(id, stage, date);
    const name = (await gate.data.listGuestRegistrations()).find((g) => g.id === id)?.fullName ?? "The guest";
    revalidatePath("/admin", "layout");
    return done(`${name} is marked as ${GUEST_STAGE_LABELS[stage]}${date ? ` (${formatCalendarDate(date, "dayMonthYear")})` : ""}.`);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
}

/** The switch "Send guest emails": site_settings guest.emails_on, never public, audited by its trigger. Separate from the weekly switch. */
export async function saveGuestSwitch(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const on = fd.get("guest_emails_on") === "on";
  try {
    await gate.data.saveSettings([{ key: "guest.emails_on", value: on, isPublic: false }]);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  revalidatePath("/admin", "layout");
  return done(on ? "Saved. The guest emails are on; the next run is at 6:30 PM India time." : "Saved. The guest emails are off.");
}
