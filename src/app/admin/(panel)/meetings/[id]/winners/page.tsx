import { createHash } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FlyerPanel } from "@/components/admin/FlyerPanel";
import { Notice, PageHeading, linkClass } from "@/components/admin/ui";
import { isUuid } from "@/lib/admin/validate";
import { winnersCaption, winnersFileName, winnersHeadline } from "@/lib/flyer/winners";
import { getWinnersFlyer } from "@/lib/flyer/winners-load";
import { serverNow } from "@/lib/test-clock";
import { adminPageData } from "../../../../_lib";

export const metadata: Metadata = { title: "Winners flyer" };

export default async function WinnersPage({ params }: PageProps<"/admin/meetings/[id]/winners">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const meeting = await admin.data.getMeeting(id);
  if (!meeting) notFound();
  const ready = meeting.status === "published" && Date.parse(meeting.endsAt ?? meeting.startsAt) <= serverNow().getTime();
  const flyer = ready ? await getWinnersFlyer(meeting, admin.data) : null;
  const version = createHash("sha256").update(JSON.stringify(flyer)).digest("hex").slice(0, 12);
  return (
    <div className="space-y-6">
      <p>
        <Link href={`/admin/meetings/${meeting.id}`} className={linkClass}>
          Back to Meeting #{meeting.number}
        </Link>
      </p>
      <PageHeading title={`Winners flyer for Meeting #${meeting.number}`} intro="Made from the winners saved after the vote and the awards added to the meeting." />
      {!ready && <Notice tone="info">{meeting.status === "published" ? "The winners flyer is ready once the meeting is over." : "Publish this meeting first. The flyer uses only what the website shows."}</Notice>}
      {ready && !flyer && <Notice tone="info">The winners could not be read right now. Please reload the page.</Notice>}
      {flyer && (flyer.gaps.length > 0 || flyer.winners.length === 0) && (
        <div data-testid="winners-gaps">
          <Notice tone="info">
            {flyer.winners.length === 0 && <span className="block">There is no winner to show yet, so there is no flyer.</span>}
            {flyer.gaps.map((g) => (
              <span key={g} className="block">
                {g}
              </span>
            ))}
            <span className="block font-normal">
              Save the winners on the{" "}
              <Link href={`/members/host/${meeting.number}`} className={linkClass}>
                voting page
              </Link>
              , or add an award on the{" "}
              <Link href={`/admin/meetings/${meeting.id}#awards`} className={linkClass}>
                meeting
              </Link>
              .
            </span>
          </Notice>
        </div>
      )}
      {flyer && flyer.winners.length > 0 && (
        <FlyerPanel
          key={version}
          imageUrl={`/admin/meetings/${meeting.id}/winners/image?v=${version}`}
          fileName={winnersFileName(flyer.number)}
          alt={`${winnersHeadline(flyer)}, Meeting #${flyer.number}: ${flyer.winners.map((w) => `${w.title}, ${w.name}`).join("; ")}`}
          caption={winnersCaption(flyer)}
        />
      )}
    </div>
  );
}
