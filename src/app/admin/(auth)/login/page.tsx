import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/admin/AuthForms";
import { Notice } from "@/components/admin/ui";
import { getAdminContext } from "@/lib/admin/auth";
import { adminTurnstileSiteKey } from "@/lib/admin/auth-config";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { signInAction } from "../../_actions/auth";
import { one } from "../../_lib";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/admin/login">) {
  const ctx = await getAdminContext();
  if (ctx.state === "admin" || ctx.state === "not_admin") redirect("/admin");
  const signedOut = one((await searchParams).signed_out) === "1";
  // Sign-in needs the Turnstile widget: Supabase Auth checks its token (CAPTCHA protection).
  const siteKey = adminTurnstileSiteKey(process.env);
  return (
    <>
      <h1 className="text-h2 font-bold text-loyal-blue">Club admin sign in</h1>
      <p className="mt-2 text-ink-soft">For the club&apos;s ExCom. Use the email and password the website owner set up for you.</p>
      <div className="mt-6">
        {ctx.state === "not_configured" || !siteKey ? (
          <Notice tone="error">{ADMIN_MESSAGES.notConfigured}</Notice>
        ) : (
          <LoginForm action={signInAction} siteKey={siteKey} notice={signedOut ? ADMIN_MESSAGES.signedOutDone : undefined} />
        )}
      </div>
    </>
  );
}
