/**
 * The agenda page's getter (spec "Meeting agenda from booked roles"): a
 * published meeting booked on the website from public_meeting_agenda(p_number)
 * (20261217090000_meeting_agenda.sql). The door already masks names (a name
 * only with consent, "Guest" for a guest); this only checks the shape. A
 * plan that does not check out is the template. Any failure, or any other
 * meeting, is null, so the page is not found.
 */
import { cacheLife, cacheTag } from "next/cache";
import { parseAgendaPlan, type AgendaPlan, type AgendaSlot } from "@/lib/roles/agenda";
import type { RoleDetails } from "@/lib/roles/site-booking";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "./cache";
import { toIsoUtc } from "./celebration";
import { readDoor } from "./read";

export type MeetingAgenda = {
  number: number;
  title: string;
  theme: string | null;
  /** ISO UTC. */
  startsAt: string;
  endsAt: string | null;
  plan: AgendaPlan | null;
  slots: AgendaSlot[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const whole = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) ? v : null);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function instant(v: unknown): string | null {
  if (typeof v !== "string") return null;
  try {
    return toIsoUtc(v);
  } catch {
    return null;
  }
}

function slotFromDoor(raw: unknown): AgendaSlot[] {
  if (!isObject(raw)) return [];
  const id = text(raw.slot_id);
  const roleName = text(raw.role_name);
  if (!id || !UUID.test(id) || !roleName || (raw.status !== "open" && raw.status !== "booked")) return [];
  const booked = raw.status === "booked";
  const details: RoleDetails = {
    speechTitle: text(raw.speech_title),
    pathwaysPath: text(raw.pathways_path),
    pathwaysLevel: whole(raw.pathways_level),
    project: text(raw.project),
    minutesMin: whole(raw.minutes_min),
    minutesMax: whole(raw.minutes_max),
    word: text(raw.word),
    idiom: text(raw.idiom),
    quote: text(raw.quote),
    theme: text(raw.theme),
  };
  return [{ id, roleName, booked, name: booked ? text(raw.display_name) : null, details }];
}

/** The door's answer as the agenda needs it; null when it is not a meeting's agenda. */
export function meetingAgendaFromDoor(raw: unknown): MeetingAgenda | null {
  if (!isObject(raw)) return null;
  const number = whole(raw.number);
  const title = text(raw.title);
  const startsAt = instant(raw.starts_at);
  if (number === null || !title || !startsAt) return null;
  const plan = parseAgendaPlan(raw.plan);
  return {
    number,
    title,
    theme: text(raw.theme),
    startsAt,
    endsAt: instant(raw.ends_at),
    plan: plan.ok ? plan.plan : null,
    slots: Array.isArray(raw.slots) ? raw.slots.flatMap(slotFromDoor) : [],
  };
}

/**
 * The agenda of a published meeting booked on the website; null otherwise.
 * Bookings, details and agenda changes refresh it through the meetings tag,
 * consent switches through the people tag.
 */
export async function getMeetingAgenda(number: number): Promise<MeetingAgenda | null> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.people, CONTENT_TAGS.meetings);
  return meetingAgendaFromDoor(await readDoor("meeting_agenda", (r) => r.publicMeetingAgenda(number)));
}
