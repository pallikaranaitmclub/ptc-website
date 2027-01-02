import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AdminHeader } from "@/components/admin/AdminHeader";
import { AdminNav } from "@/components/admin/AdminNav";
import { Notice } from "@/components/admin/ui";
import { Container } from "@/components/ui/Section";
import { getAdminContext } from "@/lib/admin/auth";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { signOutAction } from "../_actions/auth";

export const instant = false;

/** Checks the session and is_admin() on the server before showing the menu or any page. */
export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getAdminContext();
  if (ctx.state === "signed_out") redirect("/admin/login");
  // Two-step sign-in: the code step comes before any admin page; an admin who
  // has to set up, or waits to be confirmed, sees only the setup page.
  if (ctx.state === "needs_second_step") redirect("/admin/login/code");
  if (ctx.state === "needs_setup" || ctx.state === "awaiting_confirmation") redirect("/admin/two-step");

  if (ctx.state !== "admin") {
    return (
      <>
        <AdminHeader />
        <main id="main" tabIndex={-1} className="flex-1">
          <Container className="py-10 md:py-16">
            <div className="max-w-xl space-y-6">
              <h1 className="text-h2 font-bold text-loyal-blue md:text-h1">Club admin</h1>
              {ctx.state === "not_admin" ? (
                <>
                  <Notice tone="error">{ADMIN_MESSAGES.notAdmin}</Notice>
                  <p className="text-small text-ink-soft">
                    Signed in as <span className="font-semibold break-all text-ink">{ctx.user.email ?? "an account without an email"}</span>. To be
                    added, ask a club admin to add this email on the Team page.
                  </p>
                  <form action={signOutAction}>
                    <button type="submit" className="min-h-12 font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline">
                      Sign out
                    </button>
                  </form>
                </>
              ) : ctx.state === "needs_password" ? (
                <>
                  <Notice tone="error">{ADMIN_MESSAGES.needsPassword}</Notice>
                  <form action={signOutAction}>
                    <button type="submit" className="min-h-12 font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline">
                      Sign out and sign in with your password
                    </button>
                  </form>
                </>
              ) : (
                <Notice tone="error">{ctx.state === "not_configured" ? ADMIN_MESSAGES.notConfigured : ADMIN_MESSAGES.unavailable}</Notice>
              )}
            </div>
          </Container>
        </main>
      </>
    );
  }

  return (
    <>
      <AdminHeader
        menu={
          // usePathname waits for the URL on pages like /admin/meetings/[id], so the menu streams in.
          <Suspense fallback={<span aria-hidden="true" className="min-h-12 w-36 shrink-0 lg:hidden" />}>
            <AdminNav signOut={signOutAction} />
          </Suspense>
        }
      />
      <main id="main" tabIndex={-1} className="flex-1">
        <Container className="py-8 md:py-12">{children}</Container>
      </main>
    </>
  );
}
