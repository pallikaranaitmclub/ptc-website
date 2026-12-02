import type { Metadata } from "next";
import { connection } from "next/server";
import { ForgotForm } from "@/components/admin/AuthForms";
import { requestResetAction } from "../../_actions/auth";

export const metadata: Metadata = { title: "Forgot password" };

export default async function ForgotPage() {
  await connection();
  return (
    <>
      <h1 className="text-h2 font-bold text-loyal-blue">Forgot your password?</h1>
      <p className="mt-2 text-ink-soft">Enter the email you sign in with. We will send you a link to choose a new password.</p>
      <div className="mt-6">
        <ForgotForm action={requestResetAction} />
      </div>
    </>
  );
}
