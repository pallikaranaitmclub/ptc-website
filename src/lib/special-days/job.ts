/**
 * One run of the birthday alert (src/app/api/cron/special-days/route.ts).
 * The database picks today's people and claims the date before the email goes,
 * so a second run never sends a copy; a failed send is marked and the later
 * run that morning tries again. Logs hold outcomes and short codes only.
 */
import type { FormLogger } from "@/lib/forms/log";
import type { MailTransport } from "@/lib/forms/mail";
import { sendErrorCode } from "@/lib/weekly/job";
import type { SpecialDayEntry } from "./dates";
import { alertEmail } from "./messages";

export type SpecialDaysClaim =
  | { status: "off" | "nothing_today" | "already_sent" }
  | { status: "send"; date: string; to: string; today: SpecialDayEntry[]; upcoming: SpecialDayEntry[] };

export interface SpecialDaysStore {
  claim(): Promise<SpecialDaysClaim>;
  mark(date: string, ok: boolean, code: string | null): Promise<void>;
}

export type SpecialDaysOutcome = "off" | "nothing_today" | "already_sent" | "sent" | "failed" | "not_configured";

export async function runSpecialDaysJob(deps: {
  store: SpecialDaysStore;
  mail: MailTransport | null;
  from: string | null;
  siteUrl: string | null;
  log: FormLogger;
}): Promise<SpecialDaysOutcome> {
  const { store, mail, from, siteUrl, log } = deps;
  // Checked before the claim, so a day is never used up by a run that cannot send.
  if (!mail || !from || !siteUrl) {
    log("error", "special_days_run", { outcome: "not_configured" });
    return "not_configured";
  }
  const claim = await store.claim();
  if (claim.status !== "send") {
    log("info", "special_days_run", { outcome: claim.status });
    return claim.status;
  }
  try {
    await mail.send({ from, to: claim.to, ...alertEmail({ today: claim.today, upcoming: claim.upcoming, siteUrl }) });
  } catch (e) {
    const code = sendErrorCode(e);
    log("error", "special_days_run", { outcome: "failed", code });
    await store.mark(claim.date, false, code);
    return "failed";
  }
  await store.mark(claim.date, true, null);
  log("info", "special_days_run", { outcome: "sent" });
  return "sent";
}
