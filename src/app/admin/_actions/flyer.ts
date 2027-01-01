"use server";

import { revalidatePath } from "next/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { ADMIN_MESSAGES, adminErrorMessage } from "@/lib/admin/messages";
import { isEmail, isUuid } from "@/lib/admin/validate";
import { FLYER_EMAIL_KEY } from "@/lib/flyer/flyer";
import { flyerPng } from "@/lib/flyer/image";
import { sendFlyer } from "@/lib/flyer/job";
import { getFlyer } from "@/lib/flyer/load";
import { formLog } from "@/lib/forms/log";
import { readWeeklyConfig } from "@/lib/weekly/config";
import { weeklyMail } from "@/lib/weekly/runtime";

const text = (fd: FormData, name: string) => {
  const v = fd.get(name);
  return typeof v === "string" ? v.trim() : "";
};

/** Where the Thursday flyer email goes; blank turns it off. Never a public setting. */
export async function saveFlyerEmail(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const email = text(fd, "flyer_email");
  if (email && !isEmail(email)) return failed(ADMIN_MESSAGES.checkForm, { flyer_email: "Enter an email address, like name@example.com." });
  try {
    await gate.data.saveSettings([{ key: FLYER_EMAIL_KEY, value: email, isPublic: false }]);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  revalidatePath("/admin", "layout");
  return done(email ? `Saved. The flyer goes to ${email} every Thursday.` : "Saved. The Thursday email is off.");
}

/** This meeting's flyer to the saved address now (never one from the form). Shares the limit of 5 test emails in 10 minutes. */
export async function sendFlyerNow(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = text(fd, "meeting_id");
  if (!isUuid(id)) return failed("That meeting was not found. Please reload the page.");
  const config = readWeeklyConfig(process.env);
  const from = process.env.WEEKLY_FROM_EMAIL?.trim();
  const mail = weeklyMail(config);
  if (!from || !config.siteUrl || !mail) return failed("The website's emails are not set up yet (see ops/weekly-emails.md).");
  let to: string;
  let number: number;
  try {
    const [settings, meeting] = await Promise.all([gate.data.listSettings(), gate.data.getMeeting(id)]);
    const value = settings.find((s) => s.key === FLYER_EMAIL_KEY)?.value;
    to = typeof value === "string" ? value.trim() : "";
    if (!to) return failed("Save an email address first.");
    if (meeting?.status !== "published") return failed("Publish the meeting first.");
    number = meeting.number;
    if (!(await gate.data.weeklyTestSlot())) return failed("You have sent 5 test emails in the last 10 minutes. Please wait a few minutes and try again.");
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  try {
    const flyer = await getFlyer(number);
    if (!flyer) throw new Error("flyer_unreadable");
    await sendFlyer({ mail, from, to, flyer, png: flyerPng, pageUrl: `${config.siteUrl}/admin/meetings/${id}/flyer` });
  } catch {
    formLog("error", "flyer_send_now_failed", {});
    return failed("The email could not be sent. Please try again later.");
  }
  return done(`Sent to ${to}.`);
}
