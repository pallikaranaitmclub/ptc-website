import { redirect } from "next/navigation";
import { Suspense } from "react";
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

  if (ctx.state !== "admin") {
    return (
      <Container className="py-10 md:py-16">
        <div className="max-w-xl space-y-6">
          <h1 className="text-h2 font-bold text-loyal-blue md:text-h1">Club admin</h1>
          {ctx.state === "not_admin" ? (
            <>
              <Notice tone="error">{ADMIN_MESSAGES.notAdmin}</Notice>
              <p className="text-small text-ink-soft">
                Signed in as {ctx.user.email ?? "your account"}. To be added, give the admin your user ID:{" "}
                <span className="font-semibold break-all text-ink">{ctx.user.id}</span>
              </p>
              <form action={signOutAction}>
                <button type="submit" className="min-h-12 font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline">
                  Sign out
                </button>
              </form>
            </>
          ) : (
            <Notice tone="error">{ctx.state === "not_configured" ? ADMIN_MESSAGES.notConfigured : ADMIN_MESSAGES.unavailable}</Notice>
          )}
        </div>
      </Container>
    );
  }

  return (
    <>
      {/* usePathname waits for the URL on pages like /admin/meetings/[id], so the menu streams in. */}
      <Suspense fallback={<div className="min-h-16 border-b border-cool-gray bg-fair-gray" />}>
        <AdminNav signOut={signOutAction} />
      </Suspense>
      <Container className="py-8 md:py-12">{children}</Container>
    </>
  );
}
