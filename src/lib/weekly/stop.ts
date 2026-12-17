/**
 * The weekly emails' stop link (/emails/stop/<token>). Opening the page
 * changes nothing; only its form (a POST) calls weekly_emails_stop, so a
 * mail scanner that follows links never turns anyone's emails off.
 */
import type { DoorsBackend } from "@/lib/forms/backend/types";
import { formLog } from "@/lib/forms/log";

export type StopResult = "done" | "invalid" | "error";

/** A stop-link token: 64 lower-case hex characters (private.email_tokens). */
export const isStopToken = (token: unknown): token is string => typeof token === "string" && /^[0-9a-f]{64}$/.test(token);

export async function stopWeeklyEmails(token: unknown, backend: Pick<DoorsBackend, "weeklyEmailsStop"> | null): Promise<StopResult> {
  if (!isStopToken(token)) return "invalid";
  if (!backend) return "error";
  try {
    return (await backend.weeklyEmailsStop(token)) ? "done" : "invalid";
  } catch {
    formLog("error", "weekly_stop_failed", { step: "door" });
    return "error";
  }
}
