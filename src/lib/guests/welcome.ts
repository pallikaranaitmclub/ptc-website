/**
 * The welcome at once (spec "Guest invites and follow-up", scenario 1): the
 * guest form calls this right after it saves a registration with an email
 * (src/lib/forms/pipeline.ts). It goes through the same doors and send log
 * as the daily run (guest_job_state, guest_job_claim, guest_job_mark with
 * the job's secret, on the server only), so the welcome is never sent twice
 * and the guest switch, the stop link and the recipient rules all apply. A
 * failure is marked failed (or left "sending"), and the 6:30 PM run sends
 * it then, as before. Nothing here throws; logs hold short codes only.
 */
import type { FormLogger } from "@/lib/forms/log";
import type { MailTransport } from "@/lib/forms/mail";
import { sendErrorCode } from "@/lib/weekly/job";
import { isCode } from "@/lib/weekly/store";
import { guestEmail, type GuestContext } from "./messages";
import { planGuestEmails } from "./planner";
import type { GuestJobStore } from "./store";

export type WelcomeDeps = {
  now: Date;
  /** null when the job's doors are not set up (no CRON_SECRET or Supabase settings). */
  store: GuestJobStore | null;
  /** null when RESEND_API_KEY is missing. */
  mail: MailTransport | null;
  /** WEEKLY_FROM_EMAIL, or null. */
  from: string | null;
  siteUrl: string | null;
  /** The club's details, read only when an email is about to go. */
  club: () => Promise<GuestContext["club"]>;
  log: FormLogger;
};

export type WelcomeOutcome = "sent" | "failed" | "off" | "not_configured" | "skipped";

const codeOf = (e: unknown, fallback: string) => {
  const code = (e as { code?: unknown } | null)?.code;
  return isCode(code) ? code : fallback;
};

export async function sendWelcomeNow(deps: WelcomeDeps, registrationId: string): Promise<WelcomeOutcome> {
  const { store, mail, from, siteUrl, log } = deps;
  if (!store || !mail || !from || !siteUrl) {
    log("info", "guest_welcome", { outcome: "not_configured" });
    return "not_configured";
  }
  let step = "state";
  try {
    const state = await store.state();
    if (!state.enabled) return "off";
    const reg = state.registrations.find((r) => r.id === registrationId);
    if (!reg?.email) return "skipped";
    const club = await deps.club();
    // The planner's rules: before the visit starts, not sent or being sent.
    const due = planGuestEmails({ now: deps.now, startTime: club.startTime, registrations: [reg], log: state.log });
    if (!due.some((d) => d.message === "welcome")) return "skipped";
    step = "claim";
    if (!(await store.claim(registrationId, "welcome"))) return "skipped";
    const email = guestEmail("welcome", { siteUrl, club, now: deps.now }, reg);
    let code: string | null = null;
    try {
      await mail.send({ from, to: reg.email, subject: email.subject, text: email.text });
    } catch (e) {
      code = sendErrorCode(e);
    }
    step = "mark";
    await store.mark(registrationId, "welcome", code === null, code);
    log(code ? "warn" : "info", "guest_welcome", { outcome: code ? "failed" : "sent", code: code ?? undefined });
    return code ? "failed" : "sent";
  } catch (e) {
    log("error", "guest_welcome", { outcome: "failed", step, code: codeOf(e, `${step}_failed`) });
    return "failed";
  }
}
