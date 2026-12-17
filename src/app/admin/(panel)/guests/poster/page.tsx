import type { Metadata } from "next";
import Link from "next/link";
import { PrintButton } from "@/components/club/PrintButton";
import { linkClass } from "@/components/admin/ui";
import { inviteUrl } from "@/lib/guests/invite";
import { qrSvg } from "@/lib/guests/qr";
import { guestClub } from "@/lib/guests/runtime";
import { siteUrl } from "@/lib/site";
import { readWeeklyConfig } from "@/lib/weekly/config";
import { adminPageData } from "../../../_lib";

export const metadata: Metadata = { title: "Club QR code for posters" };

/**
 * The club's general QR code (spec "Guest invites and follow-up", pick 3):
 * the Visit page with no member code, for posters and flyers. Made on the
 * server as SVG, so it prints sharp at any size.
 */
export default async function GuestPosterPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  const club = await guestClub();
  const url = inviteUrl(readWeeklyConfig(process.env).siteUrl ?? siteUrl(), null, null);
  const svg = await qrSvg(url, `QR code for ${url}`);
  return (
    <div className="mx-auto max-w-md space-y-6 text-center">
      <p className="text-left print:hidden">
        <Link href="/admin/guests" className={linkClass}>
          Back to guests
        </Link>
      </p>
      <h1 className="text-h2 font-bold text-loyal-blue md:text-h1">Be our guest at {club.name}</h1>
      <p className="text-body">
        Every Sunday, {club.startTime} to {club.endTime}, at {club.venueName}. Your first two visits are free.
      </p>
      <div className="mx-auto w-full max-w-72 border border-cool-gray bg-white p-2" data-testid="poster-qr" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="text-body">
        Scan to register, or visit <span className="font-semibold break-all">{url}</span>
      </p>
      <PrintButton label="Print this page" />
    </div>
  );
}
