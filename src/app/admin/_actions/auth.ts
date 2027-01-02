"use server";

import { redirect } from "next/navigation";
import { failed, done, type AdminActionState } from "@/lib/admin/action-state";
import { requestPasswordReset, signIn, signOut, updatePassword } from "@/lib/admin/auth";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { isEmail, parseNewPassword } from "@/lib/admin/validate";
import { siteUrl } from "@/lib/site";

/** Sign in, sign out and password reset. Public sign-up does not exist. */

const text = (fd: FormData, name: string) => {
  const v = fd.get(name);
  return typeof v === "string" ? v : "";
};

/** The token the Turnstile widget puts in the form (src/components/forms/Turnstile.tsx). */
const turnstileToken = (fd: FormData) => text(fd, "cf-turnstile-response").trim();

export async function signInAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const email = text(fd, "email").trim();
  const password = text(fd, "password");
  const fieldErrors: Record<string, string> = {};
  if (!email) fieldErrors.email = "Enter your email address.";
  if (!password) fieldErrors.password = "Enter your password.";
  if (Object.keys(fieldErrors).length > 0) return failed(ADMIN_MESSAGES.checkForm, fieldErrors);
  const result = await signIn(email, password, turnstileToken(fd));
  if (result === "captcha") return failed(ADMIN_MESSAGES.captcha);
  if (result === "invalid") return failed(ADMIN_MESSAGES.wrongPassword);
  if (result === "too_many") return failed(ADMIN_MESSAGES.tooManyTries);
  if (result !== "ok") return failed(ADMIN_MESSAGES.unavailable);
  redirect("/admin");
}

export async function signOutAction(): Promise<void> {
  await signOut();
  redirect("/admin/login?signed_out=1");
}

export async function requestResetAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const email = text(fd, "email").trim();
  if (!isEmail(email)) return failed(ADMIN_MESSAGES.checkForm, { email: ADMIN_MESSAGES.enterEmail });
  const result = await requestPasswordReset(email, `${siteUrl()}/admin/auth/confirm`, turnstileToken(fd));
  if (result === "captcha") return failed(ADMIN_MESSAGES.captcha);
  // The same answer whether or not the email has a login.
  return done(ADMIN_MESSAGES.resetSent);
}

export async function setNewPasswordAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const parsed = parseNewPassword(fd);
  if (!parsed.ok) return failed(ADMIN_MESSAGES.checkForm, parsed.fieldErrors);
  const result = await updatePassword(parsed.value);
  // Only a sign-in from a reset link in the last 15 minutes may set a new password.
  if (result === "signed_out" || result === "expired") return failed(ADMIN_MESSAGES.linkExpired);
  // A login with an authenticator app enters its code first; nothing was saved.
  if (result === "needs_code") return failed(ADMIN_MESSAGES.appCodeFirst);
  if (result === "same") return failed("That is your current password. Choose a new one.", { password: "Choose a password you have not used here before." });
  if (result === "weak") return failed("That password is too easy to guess. Choose a longer one.", { password: "Use a longer password with letters and numbers." });
  if (result !== "ok") return failed(ADMIN_MESSAGES.unavailable);
  // The reset-link session is not a password sign-in, so it does not open /admin:
  // end it and sign in with the new password.
  await signOut();
  redirect("/admin/login?password_saved=1");
}
