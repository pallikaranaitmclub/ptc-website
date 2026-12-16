/**
 * The role board's getter (spec "PTC role board"): the T360 roles of one
 * published meeting from public_meeting_roles(p_number). The door already
 * matches the meeting to its T360 meeting by India date and masks names by
 * consent; this only checks the shape of what came back. Any failure, or no
 * backend, is no roles at all, so the page simply shows no board. The T360
 * sync writes straight to the database and no admin save refreshes it, so
 * the board relies on the short cache life: at most a minute behind the
 * database (PUBLIC_CACHE_LIFE). Consent switches (people) and meeting changes
 * (meetings) refresh it at once through their tags.
 */
import { cacheLife, cacheTag } from "next/cache";
import type { MeetingRoleDoorRow, SlotDoorRow } from "@/lib/forms/backend/types";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "./cache";
import { toIsoUtc } from "./celebration";
import { readDoor } from "./read";

const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

function instant(v: unknown): string | null {
  if (typeof v !== "string") return null;
  try {
    return toIsoUtc(v);
  } catch {
    return null;
  }
}

/** The door's rows with any malformed row left out; the sync time as ISO UTC; a name only on a booked role. */
export function meetingRolesFromDoor(rows: readonly unknown[]): MeetingRoleDoorRow[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((raw) => {
    if (typeof raw !== "object" || raw === null) return [];
    const r = raw as Record<string, unknown>;
    const role_name = text(r.role_name);
    if (!role_name?.trim() || (r.status !== "open" && r.status !== "booked")) return [];
    return [
      {
        role_name,
        classification: text(r.classification),
        status: r.status,
        display_name: r.status === "booked" ? text(r.display_name) : null,
        agenda_url: text(r.agenda_url),
        last_synced_at: instant(r.last_synced_at),
      },
    ];
  });
}

/** The role board rows of a published meeting; [] when there are none or they cannot be read. */
export async function getMeetingRoles(number: number): Promise<MeetingRoleDoorRow[]> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  // Names follow people's consent switches; the match follows the meeting's date.
  cacheTag(CONTENT_TAGS.people, CONTENT_TAGS.meetings);
  const rows = await readDoor("meeting_roles", (r) => r.publicMeetingRoles(number));
  return meetingRolesFromDoor(rows ?? []);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** public_meeting_slots rows with any malformed row left out; a name only on a booked slot. */
export function meetingSlotsFromDoor(rows: readonly unknown[]): SlotDoorRow[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((raw) => {
    if (typeof raw !== "object" || raw === null) return [];
    const r = raw as Record<string, unknown>;
    const slot_id = text(r.slot_id);
    const role_name = text(r.role_name);
    if (!slot_id || !UUID.test(slot_id) || !role_name?.trim() || (r.status !== "open" && r.status !== "booked")) return [];
    return [{ slot_id, role_name, status: r.status, display_name: r.status === "booked" ? text(r.display_name) : null }];
  });
}

/**
 * The slots of a published meeting booked on the website (20261216090000_site_role_booking.sql);
 * [] for any other meeting, or when they cannot be read. Bookings refresh it at once
 * through the meetings tag; consent switches through the people tag.
 */
export async function getMeetingSlots(number: number): Promise<SlotDoorRow[]> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.people, CONTENT_TAGS.meetings);
  const rows = await readDoor("meeting_slots", (r) => r.publicMeetingSlots(number));
  return meetingSlotsFromDoor(rows ?? []);
}
