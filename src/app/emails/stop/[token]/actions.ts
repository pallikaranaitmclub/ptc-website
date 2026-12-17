"use server";

import { getFormsRuntime } from "@/lib/forms/runtime";
import { stopWeeklyEmails, type StopResult } from "@/lib/weekly/stop";

export type StopState = "idle" | StopResult;

/** The stop page's form (a POST): turns the person's weekly emails off (weekly_emails_stop). */
export async function stopEmailsAction(_prev: StopState, fd: FormData): Promise<StopResult> {
  const runtime = getFormsRuntime();
  return stopWeeklyEmails(fd.get("token"), runtime.ok ? runtime.backend : null);
}
