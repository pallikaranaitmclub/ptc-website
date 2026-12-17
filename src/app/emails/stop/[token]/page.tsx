import type { Metadata } from "next";
import Link from "next/link";
import { Notice, linkClass } from "@/components/admin/ui";
import { isStopToken } from "@/lib/weekly/stop";
import { StopForm } from "./StopForm";

export const metadata: Metadata = { title: "Stop meeting reminder emails" };

/**
 * The stop link from a weekly email. Opening it changes nothing (a mail
 * scanner may open it); only the button below turns the emails off.
 */
export default async function StopEmailsPage({ params }: PageProps<"/emails/stop/[token]">) {
  const { token } = await params;
  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">Stop meeting reminder emails</h1>
      <div className="mt-6 space-y-4">
        {isStopToken(token) ? (
          <>
            <p>
              The club sends up to four short emails before each Sunday meeting. Press the button to stop them. No sign-in needed.
            </p>
            <StopForm token={token} />
          </>
        ) : (
          <Notice tone="error">This link is not valid. You can turn the emails off in My profile.</Notice>
        )}
        <p>
          <Link href="/members" className={`${linkClass} inline-flex min-h-11 items-center`}>
            Go to My profile
          </Link>
        </p>
      </div>
    </>
  );
}
