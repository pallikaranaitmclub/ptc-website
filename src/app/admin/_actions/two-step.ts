"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { ADMIN_MESSAGES, adminErrorMessage } from "@/lib/admin/messages";
import { finishSecondStepSetup, startSecondStepSetup, verifySecondStepCode, type CodeResult } from "@/lib/admin/second-step";
import { isUuid } from "@/lib/admin/validate";
import { qrSvg } from "@/lib/guests/qr";

/**
 * Two-step sign-in for admins: the code step after the password, setting up
 * an authenticator app, confirming another admin's app (Team) and the switch
 * that makes it required for every admin (Settings).
 */

/** The 6 digit code from a form, without spaces; null when it is not 6 digits. */
function codeFrom(fd: FormData): string | null {
  const raw = fd.get("code");
  const code = typeof raw === "string" ? raw.replace(/\s+/g, "") : "";
  return /^\d{6}$/.test(code) ? code : null;
}

/** Shown under the code field, not as a notice above the form. */
const badCode = () => failed("", { code: ADMIN_MESSAGES.enterCode });
const wrongCode = () => failed("", { code: ADMIN_MESSAGES.wrongCode });

/** What a code check that did not pass says, in plain words. */
function codeFailed(result: Exclude<CodeResult, "ok">): AdminActionState {
  if (result === "wrong") return wrongCode();
  if (result === "too_many") return failed(ADMIN_MESSAGES.tooManyTries);
  if (result === "signed_out") return failed(ADMIN_MESSAGES.signedOut);
  // try_again and unavailable
  return failed(ADMIN_MESSAGES.unavailable);
}

/** /admin/login/code: the code after the password. A right code opens the admin pages. */
export async function verifySignInCodeAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const code = codeFrom(fd);
  if (!code) return badCode();
  const result = await verifySecondStepCode(code, { markSession: true });
  if (result !== "ok") return codeFailed(result);
  redirect("/admin");
}

/** /admin/reset: the code before the new password form. */
export async function verifyResetCodeAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const code = codeFrom(fd);
  if (!code) return badCode();
  const result = await verifySecondStepCode(code, { markSession: false });
  // the reset link lasts 15 minutes, so the wait can outlast it
  if (result === "too_many") return failed(`${ADMIN_MESSAGES.tooManyTries} ${ADMIN_MESSAGES.newLinkMayBeNeeded}`);
  if (result !== "ok") return codeFailed(result);
  redirect("/admin/reset");
}

/** What the setup form holds after "start": the QR picture (SVG) and the key, for this admin's own login only. */
export type TwoStepSetupState = { status: "idle" | "ready" | "error"; message: string; qr: string; key: string; replaced: boolean };

const setupFailed = (message: string): TwoStepSetupState => ({ status: "error", message, qr: "", key: "", replaced: false });

/** /admin/two-step, step 1: start a new authenticator app and show its QR picture and key. */
export async function startTwoStepAction(): Promise<TwoStepSetupState> {
  const start = await startSecondStepSetup();
  if (!start.ok) {
    if (start.reason === "signed_out") return setupFailed(ADMIN_MESSAGES.signedOut);
    if (start.reason === "not_available") return setupFailed(ADMIN_MESSAGES.twoStepNotAvailable);
    if (start.reason === "not_allowed") return setupFailed(ADMIN_MESSAGES.adminsOnly);
    return setupFailed(ADMIN_MESSAGES.unavailable);
  }
  // Drawn here on the server; the picture and the key go only into this answer.
  const qr = await qrSvg(start.uri, "QR code for your authenticator app");
  return { status: "ready", message: "", qr, key: start.key, replaced: start.replaced };
}

/** /admin/two-step, step 2: the first code from the new app. */
export async function finishTwoStepAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const code = codeFrom(fd);
  if (!code) return badCode();
  const result = await finishSecondStepSetup(code);
  // The page now shows where this login stands.
  if (result === "on" || result === "awaiting") redirect("/admin/two-step");
  if (result === "wrong" || result === "try_again" || result === "too_many" || result === "signed_out") return codeFailed(result);
  if (result === "start_again") return failed(ADMIN_MESSAGES.startAgain);
  if (result === "not_allowed") return failed(ADMIN_MESSAGES.adminsOnly);
  return failed(ADMIN_MESSAGES.unavailable);
}

/** Team: an admin with two-step sign-in confirms another admin's authenticator app. */
export async function confirmTwoStep(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const raw = fd.get("user_id");
  const userId = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!isUuid(userId)) return failed("That admin was not found. Please reload the page.");
  try {
    await gate.data.confirmSecondStep(userId);
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  revalidatePath("/admin", "layout");
  return done("Confirmed. They can use the admin pages now.");
}

/** Settings: require two-step sign-in for all admins. It cannot be turned off from the website. */
export async function requireTwoStep(): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  try {
    await gate.data.requireSecondStep();
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  revalidatePath("/admin", "layout");
  return done("Two-step sign-in is now required for all admins.");
}
