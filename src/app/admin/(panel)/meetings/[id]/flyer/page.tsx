import { createHash } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FlyerEmailForms, FlyerPanel } from "@/components/admin/FlyerPanel";
import { Notice, PageHeading, linkClass } from "@/components/admin/ui";
import { isUuid } from "@/lib/admin/validate";
import { FLYER_EMAIL_KEY, flyerCaption, flyerFileName, flyerHeadline } from "@/lib/flyer/flyer";
import { getFlyer } from "@/lib/flyer/load";
import { saveFlyerEmail, sendFlyerNow } from "../../../../_actions/flyer";
import { adminPageData } from "../../../../_lib";

export const metadata: Metadata = { title: "Meeting flyer" };

export default async function FlyerPage({ params }: PageProps<"/admin/meetings/[id]/flyer">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [meeting, settings] = await Promise.all([admin.data.getMeeting(id), admin.data.listSettings()]);
  if (!meeting) notFound();
  const flyer = meeting.status === "published" ? await getFlyer(meeting.number) : null;
  const saved = settings.find((s) => s.key === FLYER_EMAIL_KEY)?.value;
  const email = typeof saved === "string" ? saved : "";
  // A new address whenever the flyer's words change, so the picture is made again.
  const version = createHash("sha256").update(JSON.stringify(flyer)).digest("hex").slice(0, 12);
  return (
    <div className="space-y-6">
      <p>
        <Link href={`/admin/meetings/${meeting.id}`} className={linkClass}>
          Back to Meeting #{meeting.number}
        </Link>
      </p>
      <PageHeading title={`Flyer for Meeting #${meeting.number}`} intro="Made from the meeting's details and booked roles. It changes by itself when they change." />
      {!flyer ? (
        <Notice tone="info">{meeting.status === "published" ? "The flyer could not be read right now. Please reload the page." : "Publish this meeting first. The flyer uses only what the website shows."}</Notice>
      ) : (
        <>
          {flyer.gaps.length > 0 && (
            <div data-testid="flyer-gaps">
              <Notice tone="info">
                {flyer.gaps.map((g) => (
                  <span key={g} className="block">
                    {g}
                  </span>
                ))}
                <span className="block font-normal">
                  Fill these in on the{" "}
                  <Link href={`/admin/meetings/${meeting.id}`} className={linkClass}>
                    meeting
                  </Link>
                  , or share the flyer as it is.
                </span>
              </Notice>
            </div>
          )}
          <FlyerPanel
            key={version}
            imageUrl={`/admin/meetings/${meeting.id}/flyer/image?v=${version}`}
            fileName={flyerFileName(flyer.number)}
            alt={`Flyer for Meeting #${flyer.number}: ${flyerHeadline(flyer)}, ${flyer.date}, ${flyer.time}`}
            caption={flyerCaption(flyer)}
          />
          <FlyerEmailForms key={email} email={email} meetingId={meeting.id} saveAction={saveFlyerEmail} sendAction={sendFlyerNow} />
        </>
      )}
    </div>
  );
}
