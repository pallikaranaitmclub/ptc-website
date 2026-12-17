import type { Metadata } from "next";
import { Notice } from "@/components/admin/ui";
import { isStopToken } from "@/lib/weekly/stop";
import { GuestStopForm } from "./GuestStopForm";

export const metadata: Metadata = { title: "Stop emails from the club" };

/**
 * The stop link from a guest email (welcome, reminder, thank-you, come
 * again). Opening it changes nothing (a mail scanner may open it); only the
 * button turns every guest email to that address off. Under /emails, so the
 * visitor stats never count it (src/lib/visits/classify.ts).
 */
export default async function GuestStopPage({ params }: PageProps<"/emails/guest-stop/[token]">) {
  const { token } = await params;
  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">Stop emails from the club</h1>
      <div className="mt-6 space-y-4">
        {isStopToken(token) ? (
          <>
            <p>You registered to visit the club as a guest. Press the button and we will not email you again. No sign-in needed.</p>
            <GuestStopForm token={token} />
          </>
        ) : (
          <Notice tone="error">This link is not valid. Please message the club on WhatsApp and we will stop the emails.</Notice>
        )}
      </div>
    </>
  );
}
