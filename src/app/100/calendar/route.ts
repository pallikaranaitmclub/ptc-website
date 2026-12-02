import { connection } from "next/server";
import { buildCelebrationIcs } from "@/lib/celebration/seo";
import { getCelebration, getSiteSettings } from "@/lib/content";

/** GET /100/calendar: an .ics file for the 100th Milestone Meeting. */
export async function GET() {
  await connection(); // DTSTAMP is the time the file is made
  const [celebration, settings] = await Promise.all([getCelebration(), getSiteSettings()]);
  return new Response(buildCelebrationIcs(celebration, settings, new Date()), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="ptc-100th-milestone-meeting.ics"',
      "Cache-Control": "no-store",
    },
  });
}
