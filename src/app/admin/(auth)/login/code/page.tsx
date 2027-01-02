import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppCodeForm } from "@/components/admin/TwoStepForms";
import { getAdminContext } from "@/lib/admin/auth";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { signOutAction } from "../../../_actions/auth";
import { verifySignInCodeAction } from "../../../_actions/two-step";

export const metadata: Metadata = { title: "Two-step sign-in" };

/**
 * The second step of the admin sign-in: after the password, an admin with an
 * authenticator app enters its 6 digit code here. Anyone else is sent on:
 * signed out to the sign-in page, everybody else to /admin, which shows
 * where they stand.
 */
export default async function LoginCodePage() {
  const ctx = await getAdminContext();
  if (ctx.state === "signed_out") redirect("/admin/login");
  if (ctx.state !== "needs_second_step") redirect("/admin");
  return (
    <>
      <h1 className="text-h2 font-bold text-loyal-blue">Two-step sign-in</h1>
      <p className="mt-2 text-ink-soft">{ADMIN_MESSAGES.enterCode}</p>
      <div className="mt-6 space-y-4">
        <AppCodeForm action={verifySignInCodeAction} />
        <form action={signOutAction}>
          <button type="submit" className="min-h-12 font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline">
            Sign out
          </button>
        </form>
      </div>
    </>
  );
}
