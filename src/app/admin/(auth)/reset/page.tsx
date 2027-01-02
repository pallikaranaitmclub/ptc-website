import type { Metadata } from "next";
import Link from "next/link";
import { NewPasswordForm } from "@/components/admin/AuthForms";
import { AppCodeForm } from "@/components/admin/TwoStepForms";
import { Notice, linkClass } from "@/components/admin/ui";
import { recoverySessionState } from "@/lib/admin/auth";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { setNewPasswordAction } from "../../_actions/auth";
import { verifyResetCodeAction } from "../../_actions/two-step";

export const metadata: Metadata = { title: "Choose a new password" };

/**
 * Opened from the reset email (through /admin/auth/confirm, which signs the
 * person in). Only a sign-in from a reset link in the last 15 minutes may
 * choose a new password; anyone else is sent to ask for a new link. A login
 * with an authenticator app (two-step sign-in) enters its code first.
 */
export default async function ResetPage() {
  const state = await recoverySessionState();
  return (
    <>
      <h1 className="text-h2 font-bold text-loyal-blue">Choose a new password</h1>
      <div className="mt-6 space-y-6">
        {state === "ok" ? (
          <NewPasswordForm action={setNewPasswordAction} />
        ) : state === "needs_code" ? (
          <AppCodeForm action={verifyResetCodeAction} notice={ADMIN_MESSAGES.appCodeFirst} />
        ) : (
          <>
            <Notice tone="error">{state === "unavailable" ? ADMIN_MESSAGES.unavailable : ADMIN_MESSAGES.linkExpired}</Notice>
            <p>
              <Link href="/admin/forgot" className={linkClass}>
                Ask for a new link
              </Link>
            </p>
          </>
        )}
      </div>
    </>
  );
}
