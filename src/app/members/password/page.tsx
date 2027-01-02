import type { Metadata } from "next";
import { Notice, cardClass } from "@/components/admin/ui";
import { AppCodeForm } from "@/components/admin/TwoStepForms";
import { MemberCodeForm, MemberNewPasswordForm } from "@/components/members/MemberLoginForm";
import { adminTurnstileSiteKey } from "@/lib/admin/auth-config";
import { memberPasswordStep } from "@/lib/members/auth";
import { MEMBER_MESSAGES } from "@/lib/members/messages";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { requestCodeAction, setPasswordAction, verifyAppCodeAction, verifyCodeAction } from "../actions";

export const metadata: Metadata = { title: "Set or reset your password" };

/**
 * First password, forgotten password and changed password are one path: an
 * email code, then the new password within 15 minutes (memberPasswordStep).
 * A login with an authenticator app (an admin's two-step sign-in) enters its
 * code between the two. Open to signed-out visitors (src/proxy.ts).
 */
export default async function MemberPasswordPage({ searchParams }: PageProps<"/members/password">) {
  const current = await memberPasswordStep();
  const expired = (await searchParams).expired === "1";
  const siteKey = adminTurnstileSiteKey(process.env);
  const ready = current.step !== "unavailable" && siteKey !== null;
  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">{current.step === "password" ? "Choose your password" : "Set or reset your password"}</h1>
      <p className="mt-4 text-ink-soft">
        {current.step === "password"
          ? "You are signed in. Next time, sign in with your email and this password."
          : "Enter the email the club has for you. We send a 6 digit code to check it is you, then you choose your password."}
      </p>
      <div className={`mt-8 ${cardClass} space-y-6`}>
        {!ready ? (
          <Notice tone="error">{MEMBER_MESSAGES.unavailable}</Notice>
        ) : current.step === "password" ? (
          <MemberNewPasswordForm action={setPasswordAction} email={current.email} />
        ) : current.step === "app_code" ? (
          <AppCodeForm action={verifyAppCodeAction} notice={ADMIN_MESSAGES.appCodeFirst} />
        ) : (
          <>
            {expired && <Notice tone="error">{MEMBER_MESSAGES.passwordExpired}</Notice>}
            <MemberCodeForm requestCode={requestCodeAction} verifyCode={verifyCodeAction} siteKey={siteKey} email={current.email ?? undefined} />
          </>
        )}
      </div>
    </>
  );
}
