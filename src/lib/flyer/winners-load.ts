import "server-only";
import type { AdminData, Meeting } from "@/lib/admin/types";
import { getSiteSettings } from "@/lib/content";
import { readDoor } from "@/lib/content/read";
import { awardVoteCategory, WALL_TITLES } from "@/lib/recap/awards";
import { recapFromJson } from "@/lib/recap/parse";
import { siteUrl } from "@/lib/site";
import { buildWinnersFlyer, type WinnersFlyer } from "./winners";

/**
 * A finished, published meeting's winners flyer; null when the read fails.
 * Names come only from the public door, never from the admin's own awards
 * list, which is read just to say what is left out. Not cached: saving a vote
 * winner refreshes no tag, and the admin opens this right after the meeting.
 */
export async function getWinnersFlyer(meeting: Pick<Meeting, "id" | "number" | "startsAt" | "theme" | "venueOverride">, data: AdminData): Promise<WinnersFlyer | null> {
  const [rows, recapRaw, byHand, settings] = await Promise.all([
    readDoor("awards", (r) => r.publicAwards()),
    readDoor("meeting_recap", (r) => r.publicMeetingRecap(meeting.number)),
    data.listAwards(),
    getSiteSettings(),
  ]);
  if (!rows) return null;
  const shown = rows.filter((a) => a.meeting_number === meeting.number);
  const shownCategories = new Set(shown.map((a) => awardVoteCategory(a.title)));
  const hidden = [
    ...byHand.filter((a) => a.meetingId === meeting.id && !shown.some((s) => s.id === a.id)).map((a) => a.title),
    // A vote winner with no public name, unless that award is on the flyer already (added by hand).
    ...(recapFromJson(recapRaw)?.winners ?? []).filter((w) => !w.displayName && !shownCategories.has(w.category)).map((w) => WALL_TITLES[w.category]),
  ];
  return buildWinnersFlyer({
    number: meeting.number,
    startsAt: meeting.startsAt,
    theme: meeting.theme,
    awards: shown.map((a) => ({ title: a.title, name: a.full_name })),
    hidden,
    venueName: meeting.venueOverride?.trim() || settings.venue.name,
    clubName: settings.club.name,
    siteUrl: siteUrl(),
  });
}
