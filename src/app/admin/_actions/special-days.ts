"use server";

import { revalidatePath } from "next/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { ADMIN_MESSAGES, adminErrorMessage } from "@/lib/admin/messages";
import { isEmail, isUuid } from "@/lib/admin/validate";
import { formLog } from "@/lib/forms/log";
import { ALERT_EMAIL_KEY, addDays, indiaDate, parseSpecialDays } from "@/lib/special-days/dates";
import { alertEmail } from "@/lib/special-days/messages";
import { serverNow } from "@/lib/test-clock";
import { readWeeklyConfig } from "@/lib/weekly/config";
import { weeklyMail } from "@/lib/weekly/runtime";

const text = (fd: FormData, name: string) => {
  const v = fd.get(name);
  return typeof v === "string" ? v.trim() : "";
};

/** A person's birthday and anniversary, entered by an admin (audited by the table's trigger). */
export async function savePersonSpecialDays(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const personId = text(fd, "person_id");
  if (!isUuid(personId)) return failed("That person was not found. Please reload the page.");
  const parsed = parseSpecialDays(fd);
  if (!parsed.ok) return failed(ADMIN_MESSAGES.checkForm, parsed.fieldErrors);
  try {
    await gate.data.saveSpecialDays(personId, parsed.value);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  revalidatePath("/admin", "layout");
  return done("Saved.");
}

/** Where the morning alert goes; blank turns it off. Never a public setting. */
export async function saveSpecialDaysAlertEmail(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const email = text(fd, "alert_email");
  if (email && !isEmail(email)) return failed(ADMIN_MESSAGES.checkForm, { alert_email: "Enter an email address, like name@example.com." });
  try {
    await gate.data.saveSettings([{ key: ALERT_EMAIL_KEY, value: email, isPublic: false }]);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  revalidatePath("/admin", "layout");
  return done(email ? `Saved. The alert goes to ${email}.` : "Saved. The alert is off.");
}

/** A made-up alert to the saved address (never one from the form), marked [Test]. Shares the limit of 5 test emails in 10 minutes. */
export async function sendSpecialDaysTest(_prev: AdminActionState, _fd: FormData): Promise<AdminActionState> {
  void _fd;
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const config = readWeeklyConfig(process.env);
  const from = process.env.WEEKLY_FROM_EMAIL?.trim();
  const transport = weeklyMail(config);
  if (!from || !config.siteUrl || !transport) return failed("The website's emails are not set up yet (see ops/weekly-emails.md).");
  let to: string;
  try {
    const value = (await gate.data.listSettings()).find((s) => s.key === ALERT_EMAIL_KEY)?.value;
    to = typeof value === "string" ? value.trim() : "";
    if (!to) return failed("Save an email address first.");
    if (!(await gate.data.weeklyTestSlot())) return failed("You have sent 5 test emails in the last 10 minutes. Please wait a few minutes and try again.");
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  const today = indiaDate(serverNow());
  const email = alertEmail({
    today: [{ name: "Sample Member", kind: "birthday", date: today, phone: null }],
    upcoming: [{ name: "Another Sample", kind: "anniversary", date: addDays(today, 3), phone: null }],
    siteUrl: config.siteUrl,
  });
  try {
    await transport.send({ from, to, subject: `[Test] ${email.subject}`, text: email.text });
  } catch {
    formLog("error", "special_days_test_failed", {});
    return failed("The test email could not be sent. Please try again later.");
  }
  return done(`Test sent to ${to}.`);
}
