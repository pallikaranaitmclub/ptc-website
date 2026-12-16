"use server";

import { revalidatePath } from "next/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { keepKnownPairings } from "@/lib/admin/agenda";
import { adminGate } from "@/lib/admin/guard";
import { adminErrorMessage } from "@/lib/admin/messages";
import { refreshPublic } from "@/lib/admin/revalidate";
import { isAdminError } from "@/lib/admin/types";
import { isUuid } from "@/lib/admin/validate";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { parseAgendaPlan, storedPlan } from "@/lib/roles/agenda";

/**
 * The agenda editor on a meeting's admin screen (20261217090000_meeting_agenda.sql).
 * intent "save" with plan (the editor's segments and pairings as JSON), or
 * "reset" (back to the template). The template unchanged is stored as no
 * changes; pairings whose slots are gone are dropped. Audited by the meetings
 * trigger; the public agenda page refreshes at once.
 */
const text = (fd: FormData, name: string) => {
  const v = fd.get(name);
  return typeof v === "string" ? v : "";
};

const PART_MESSAGES: Record<string, string> = {
  segments: "Each segment needs 1 to 120 minutes, and a custom one a title of up to 80 characters.",
  pairings: "A speaker can be paired only with an evaluator of this meeting, each once. Please reload the page.",
  plan: "The agenda could not be read. Please reload the page and try again.",
};

export async function agendaAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const meetingId = text(fd, "meeting_id");
  if (!isUuid(meetingId)) return failed("That meeting was not found. Please reload the page.");
  const intent = text(fd, "intent");
  let message: string;
  try {
    if (intent === "reset") {
      await gate.data.saveAgendaPlan(meetingId, null);
      message = "Back to the template agenda.";
    } else if (intent === "save") {
      let raw: unknown;
      try {
        raw = JSON.parse(text(fd, "plan"));
      } catch {
        return failed(PART_MESSAGES.plan);
      }
      const parsed = parseAgendaPlan(raw);
      if (!parsed.ok) return failed(PART_MESSAGES[parsed.part]);
      const { slots } = await gate.data.roleSlots(meetingId);
      const plan = parsed.plan && storedPlan(keepKnownPairings(parsed.plan, slots));
      await gate.data.saveAgendaPlan(meetingId, plan);
      message = "Agenda saved. The website shows it now.";
    } else {
      return failed("Please reload the page and try again.");
    }
  } catch (e) {
    if (isAdminError(e) && e.code === "invalid" && e.detail && PART_MESSAGES[e.detail]) return failed(PART_MESSAGES[e.detail]);
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.meetings);
  revalidatePath(`/admin/meetings/${meetingId}`);
  return done(message);
}
