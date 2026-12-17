"use server";

import { formLog } from "@/lib/forms/log";
import { getFormsRuntime } from "@/lib/forms/runtime";
import { isStopToken, type StopResult } from "@/lib/weekly/stop";

export type GuestStopState = "idle" | StopResult;

/** The guest stop page's form (a POST): turns off every guest email to that address (guest_emails_stop). */
export async function stopGuestEmailsAction(_prev: GuestStopState, fd: FormData): Promise<StopResult> {
  const token = fd.get("token");
  if (!isStopToken(token)) return "invalid";
  const runtime = getFormsRuntime();
  if (!runtime.ok) return "error";
  try {
    return (await runtime.backend.guestEmailsStop(token)) ? "done" : "invalid";
  } catch {
    formLog("error", "guest_stop_failed", { step: "door" });
    return "error";
  }
}
