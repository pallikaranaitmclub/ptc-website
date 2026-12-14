import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Notice, cardClass } from "@/components/admin/ui";
import { MemberLoginForm } from "@/components/members/MemberLoginForm";
import { adminTurnstileSiteKey } from "@/lib/admin/auth-config";
import { getMemberContext } from "@/lib/members/auth";
import { MEMBER_MESSAGES } from "@/lib/members/messages";
import { requestCodeAction, verifyCodeAction } from "../actions";

export const metadata: Metadata = { title: "Member login" };

const NOT_SET_UP = "Member login is not set up yet. Please try again later.";

export default async function MemberLoginPage({ searchParams }: PageProps<"/members/login">) {
  const ctx = await getMemberContext();
  if (ctx.state === "member" || ctx.state === "not_linked") redirect("/members");
  const signedOut = (await searchParams).signed_out === "1";
  // The email step needs the Turnstile widget: Supabase Auth checks its token (CAPTCHA protection).
  const siteKey = adminTurnstileSiteKey(process.env);
  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">Member login</h1>
      <p className="mt-4 text-ink-soft">For club members. Enter the email the club has for you and we will send you a 6 digit code. No password needed.</p>
      <div className={`mt-8 ${cardClass}`}>
        {ctx.state === "not_configured" || !siteKey ? (
          <Notice tone="error">{NOT_SET_UP}</Notice>
        ) : (
          <MemberLoginForm
            requestCode={requestCodeAction}
            verifyCode={verifyCodeAction}
            siteKey={siteKey}
            notice={signedOut ? MEMBER_MESSAGES.signedOutDone : undefined}
          />
        )}
      </div>
    </>
  );
}
