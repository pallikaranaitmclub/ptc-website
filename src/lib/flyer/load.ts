import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getMeetingAgenda } from "@/lib/content/agenda";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import { meetingFromDoor, getSiteSettings } from "@/lib/content";
import { readDoor } from "@/lib/content/read";
import { getMeetingRoles } from "@/lib/content/roles";
import { fullAddress } from "@/lib/links";
import { slotNameKey } from "@/lib/roles/site-booking";
import { siteUrl } from "@/lib/site";
import { buildFlyer, type Flyer, type FlyerRole } from "./flyer";

/**
 * One published meeting's flyer from the public read doors (names already
 * masked by consent); null for a draft, an unknown number or a failed read.
 * Admin saves refresh it at once through the tags; the T360 sync within a minute.
 */
export async function getFlyer(number: number): Promise<Flyer | null> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.meetings, CONTENT_TAGS.people, CONTENT_TAGS.settings);
  const [row, agenda, t360, settings] = await Promise.all([
    readDoor("meeting", (r) => r.publicMeeting(number)),
    getMeetingAgenda(number),
    getMeetingRoles(number),
    getSiteSettings(),
  ]);
  if (!row) return null;
  const meeting = meetingFromDoor(row);
  const roles: FlyerRole[] = agenda
    ? agenda.slots.map((s) => ({ roleName: s.roleName, booked: s.booked, name: s.name }))
    : t360.map((r) => ({ roleName: r.role_name, booked: r.status === "booked", name: r.display_name }));
  // The Toastmaster may have typed the theme with their booking (as on the agenda).
  const tmodTheme = agenda?.slots.find((s) => ["toastmaster of the day", "tmod"].includes(slotNameKey(s.roleName)))?.details.theme;
  return buildFlyer({
    number: meeting.number,
    startsAt: meeting.startsAt,
    endsAt: meeting.endsAt,
    theme: tmodTheme || meeting.theme,
    chiefGuests: (row.chief_guests ?? []).map((g) => ({ name: g.full_name, role: g.role_label })),
    roles,
    venueName: row.venue_override?.trim() || settings.venue.name,
    // A meeting somewhere else shows only the place typed for it.
    address: row.venue_override?.trim() ? "" : fullAddress(settings.venue),
    contact: settings.contact.isPlaceholder ? null : { name: settings.contact.name, phone: settings.contact.phoneDisplay },
    clubName: settings.club.name,
    siteUrl: siteUrl(),
  });
}
