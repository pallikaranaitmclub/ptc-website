import type { Metadata } from "next";
import Link from "next/link";
import { NewPasswordForm } from "@/components/admin/AuthForms";
import { Notice, linkClass } from "@/components/admin/ui";
import { signedInUser } from "@/lib/admin/auth";
import { setNewPasswordAction } from "../../_actions/auth";

export const metadata: Metadata = { title: "Choose a new password" };

/** Opened from the reset email (through /admin/auth/confirm, which signs the person in). */
export default async function ResetPage() {
  const user = await signedInUser();
  return (
    <>
      <h1 className="text-h2 font-bold text-loyal-blue">Choose a new password</h1>
      <div className="mt-6 space-y-6">
        {user ? (
          <NewPasswordForm action={setNewPasswordAction} />
        ) : (
          <>
            <Notice tone="error">This reset link has expired or was already used.</Notice>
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
