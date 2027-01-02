import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { TwoStepSetup } from "@/components/admin/TwoStepForms";
import { Notice, linkClass } from "@/components/admin/ui";
import { getAdminAccess, type AdminAccess } from "@/lib/admin/auth";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { recordOwnSecondStep } from "@/lib/admin/second-step";
import { signOutAction } from "../../_actions/auth";
import { finishTwoStepAction, startTwoStepAction } from "../../_actions/two-step";

export const metadata: Metadata = { title: "Two-step sign-in" };

type View = "set_up" | "on" | "awaiting" | "not_admin" | "needs_password" | "not_available" | "not_configured" | "unavailable";

/** What this page shows for a signed-in login (signed out and the code step are sent elsewhere first). */
function viewOf({ ctx, step }: AdminAccess): View | "finish" {
  switch (ctx.state) {
    case "admin":
      // no two-step state: the database does not have two-step sign-in yet
      return step === null ? "not_available" : step.confirmed ? "on" : "set_up";
    case "needs_setup":
      // an app that is set up with nothing recorded is finished here
      return step?.hasVerifiedFactor ? "finish" : "set_up";
    case "awaiting_confirmation":
      return "awaiting";
    case "not_admin":
      return "not_admin";
    case "needs_password":
      return "needs_password";
    case "not_configured":
      return "not_configured";
    default:
      return "unavailable";
  }
}

/**
 * Two-step sign-in for the signed-in admin's own login: set up an
 * authenticator app, or see that it is on. For admins signed in with their
 * password only; a login that is already set up sees its status and nothing
 * else.
 */
export default async function TwoStepPage({ searchParams }: { searchParams: Promise<{ checked?: string | string[] }> }) {
  // "Check again" comes back here with ?checked=1
  const checkedAgain = (await searchParams).checked === "1";
  const access = await getAdminAccess();
  if (access.ctx.state === "signed_out") redirect("/admin/login");
  if (access.ctx.state === "needs_second_step") redirect("/admin/login/code");
  let view = viewOf(access);
  if (view === "finish") {
    const recorded = await recordOwnSecondStep();
    view = recorded === "on" ? "on" : recorded === "awaiting" ? "awaiting" : "unavailable";
  }
  const signedInAs = "user" in access.ctx ? access.ctx.user.email : null;
  return (
    <>
      <h1 className="text-h2 font-bold text-loyal-blue">Two-step sign-in</h1>
      <div className="mt-4 space-y-4">
        {view === "set_up" ? (
          <TwoStepSetup start={startTwoStepAction} finish={finishTwoStepAction} notice={access.ctx.state === "needs_setup" ? ADMIN_MESSAGES.needsSetupFirst : undefined} />
        ) : view === "on" ? (
          <>
            <Notice tone="ok">{ADMIN_MESSAGES.twoStepOn}</Notice>
            <p>
              <Link href="/admin" className={linkClass}>
                Go to the admin dashboard
              </Link>
            </p>
          </>
        ) : view === "awaiting" ? (
          <>
            <Notice tone="info">{ADMIN_MESSAGES.awaitingConfirmation}</Notice>
            <p className="text-small text-ink-soft">Ask another admin to open Team and tap Confirm two-step beside your name. Then tap Check again.</p>
            <p>
              <Link href="/admin/two-step?checked=1" className={`${linkClass} inline-flex min-h-11 items-center`}>
                Check again
              </Link>
            </p>
            {checkedAgain && (
              <p role="status" className="font-semibold text-ink">
                Not confirmed yet.
              </p>
            )}
          </>
        ) : view === "not_admin" ? (
          <Notice tone="info">
            {ADMIN_MESSAGES.adminsOnly}{" "}
            <Link href="/members" className={linkClass}>
              Go to the member pages
            </Link>
            .
          </Notice>
        ) : view === "not_available" ? (
          <>
            <Notice tone="info">{ADMIN_MESSAGES.twoStepNotAvailable}</Notice>
            <p>
              <Link href="/admin" className={`${linkClass} inline-flex min-h-11 items-center`}>
                Go to the admin dashboard
              </Link>
            </p>
          </>
        ) : (
          <Notice tone="error">{view === "needs_password" ? ADMIN_MESSAGES.needsPassword : view === "not_configured" ? ADMIN_MESSAGES.notConfigured : ADMIN_MESSAGES.unavailable}</Notice>
        )}
        {signedInAs && view !== "on" && (
          <form action={signOutAction} className="text-small text-ink-soft">
            Signed in as <span className="font-semibold break-all text-ink">{signedInAs}</span>.{" "}
            <button type="submit" className="min-h-11 font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline">
              Sign out
            </button>
          </form>
        )}
      </div>
    </>
  );
}
