import { getSiteSettings } from "@/lib/content";
import { fullAddress } from "@/lib/links";
import { buildVisitIcs, isSunday } from "@/lib/forms/visit-dates";

/** GET /visit/calendar?date=YYYY-MM-DD: an .ics file for a guest visit that Sunday. */
export async function GET(request: Request) {
  const date = new URL(request.url).searchParams.get("date") ?? "";
  if (!isSunday(date)) {
    return new Response("Please choose a Sunday, written as YYYY-MM-DD.", { status: 400 });
  }
  const { club, schedule, venue } = await getSiteSettings();
  const ics = buildVisitIcs({
    date,
    clubName: club.name,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    arriveBy: schedule.arriveBy,
    venueName: venue.name,
    address: fullAddress(venue),
    stamp: new Date(),
  });
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="ptc-visit-${date}.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
