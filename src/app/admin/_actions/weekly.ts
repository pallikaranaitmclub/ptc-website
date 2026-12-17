"use server";

import { revalidatePath } from "next/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { adminErrorMessage } from "@/lib/admin/messages";
import { formLog } from "@/lib/forms/log";
import { serverNow } from "@/lib/test-clock";
import { loadWeeklyPanel } from "@/lib/weekly/admin-panel";
import { readWeeklyConfig } from "@/lib/weekly/config";
import { WEEKLY_MESSAGES, type WeeklyMessage } from "@/lib/weekly/planner";
import { weeklyMail, weeklyVenue } from "@/lib/weekly/runtime";

/** The master switch "Send weekly emails": site_settings weekly.emails_on, never public, audited by its trigger. */
export async function saveWeeklySwitch(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const on = fd.get("weekly_emails_on") === "on";
  try {
    await gate.data.saveSettings([{ key: "weekly.emails_on", value: on, isPublic: false }]);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  revalidatePath("/admin", "layout");
  return done(on ? "Saved. The weekly emails are on; the next run is at 6:30 PM India time." : "Saved. The weekly emails are off.");
}

const isMessage = (v: unknown): v is WeeklyMessage => typeof v === "string" && (WEEKLY_MESSAGES as readonly string[]).includes(v);

/**
 * "Send test to me": the chosen message for the next website meeting, sent
 * only to the signed-in admin's own email (never an address from the form),
 * marked [Test], with no stop link. Nothing is written to the send log.
 * At most 5 per admin in 10 minutes (admin_weekly_test_slot).
 */
export async function sendWeeklyTest(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const message = fd.get("message");
  if (!isMessage(message)) return failed("Choose one of the four messages.");
  const to = gate.user.email?.trim();
  if (!to) return failed("Your admin account has no email, so there is nowhere to send the test.");
  const config = readWeeklyConfig(process.env);
  const from = process.env.WEEKLY_FROM_EMAIL?.trim();
  const transport = weeklyMail(config);
  if (!from || !config.siteUrl || !transport) return failed("The weekly emails are not set up yet (see ops/weekly-emails.md).");
  try {
    if (!(await gate.data.weeklyTestSlot())) return failed("You have sent 5 test emails in the last 10 minutes. Please wait a few minutes and try again.");
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  try {
    const panel = await loadWeeklyPanel(gate.data, { now: serverNow(), venue: await weeklyVenue(), siteUrl: config.siteUrl });
    if (!panel.meeting) return failed("There is no upcoming meeting booked on the website to preview.");
    const person = (await gate.data.listPeople()).find((p) => p.email?.trim().toLowerCase() === to.toLowerCase());
    const email = panel.previewFor(message, { id: person?.id ?? "preview", fullName: person?.fullName ?? "Member" });
    await transport.send({ from, to, subject: `[Test] ${email.subject}`, text: email.text });
  } catch {
    formLog("error", "weekly_test_failed", { kind: message });
    return failed("The test email could not be sent. Please try again later.");
  }
  return done(`Test sent to ${to}.`);
}
