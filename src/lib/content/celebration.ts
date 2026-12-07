/**
 * Pure helpers for the celebration and the guestbook. celebrationFromDoor
 * maps what public_celebration() returns onto the same Celebration shape the
 * seed uses, so the page does not change when the database replaces the seed.
 */
import type { CelebrationGuestJson, CelebrationJson, GuestbookRow } from "@/lib/forms/backend/types";
import type { FormLogger } from "@/lib/forms/log";
import { fullAddress } from "@/lib/links";
import { indiaDate } from "@/lib/forms/visit-dates";
import type { AgendaItem, Celebration, LeaderMessage, SiteSettings, Wish } from "./types";

/** Any timestamptz text (e.g. 2026-12-13T10:30:00+00:00) as ISO UTC with milliseconds. */
export function toIsoUtc(value: string): string {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new Error(`Not a timestamp: "${value}"`);
  return new Date(ms).toISOString();
}

function agendaFromJson(value: unknown): AgendaItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    if (typeof row !== "object" || row === null) return [];
    const r = row as { time?: unknown; item?: unknown; who?: unknown };
    if (typeof r.item !== "string" || r.item.trim() === "") return [];
    const who = typeof r.who === "string" && r.who.trim() !== "" ? r.who : null;
    return [{ time: typeof r.time === "string" && r.time.trim() !== "" ? r.time : null, title: r.item, ...(who ? { who } : {}) }];
  });
}

/**
 * "Messages from our leaders": the chief guests (already masked by the read
 * door) who sent a message, in the door's order. Plain text; never HTML.
 */
export function leaderMessagesFrom(guests: readonly CelebrationGuestJson[]): LeaderMessage[] {
  return guests.flatMap((g) => {
    const message = g.message?.trim();
    return message ? [{ name: g.full_name, role: g.role_label, message, photoPath: g.photo_path }] : [];
  });
}

export function celebrationFromDoor(door: CelebrationJson): Celebration {
  const startsAt = toIsoUtc(door.starts_at);
  const endsAt = toIsoUtc(door.ends_at ?? door.starts_at);
  const agenda = agendaFromJson(door.agenda);
  // phone and email are already masked by the door (null without consent)
  const guests = door.chief_guests.map((g) => ({
    name: g.full_name,
    role: g.role_label,
    bio: g.bio,
    ...(g.phone ? { phone: g.phone } : {}),
    ...(g.email ? { email: g.email } : {}),
  }));
  return {
    title: door.title,
    meeting: { number: door.number, isPendingConfirmation: false },
    date: indiaDate(new Date(startsAt)),
    startsAt,
    endsAt,
    path: "/100",
    venueOverride: door.venue_override,
    theme: { isPlaceholder: door.theme === null, value: door.theme },
    agenda: agenda.length > 0 ? { isPlaceholder: false, items: agenda } : { isPlaceholder: true, items: [{ time: null, title: null }] },
    chiefGuests:
      guests.length > 0
        ? { isPlaceholder: false, items: guests }
        : { isPlaceholder: true, items: [{ name: null, role: "Chief guest", bio: null }] },
    leaderMessages: leaderMessagesFrom(door.chief_guests),
    details: {
      isPlaceholder: agenda.length === 0 || guests.length === 0,
      agenda: agenda.length > 0 ? "Agenda announced" : "Agenda to be announced",
      chiefGuests: guests.length > 0 ? "Chief guests announced" : "Chief guests to be announced",
    },
  };
}

/**
 * The celebration from public_celebration() through the backend, so the page
 * and the RSVP action use the meeting number the database holds. The seed is
 * used only when there is no backend to read, no published milestone meeting,
 * or the read fails.
 */
export async function celebrationFromReader(
  reader: { publicCelebration(): Promise<CelebrationJson | null> } | null,
  fallback: Celebration,
  log?: FormLogger,
): Promise<Celebration> {
  if (!reader) return fallback;
  try {
    const door = await reader.publicCelebration();
    return door ? celebrationFromDoor(door) : fallback;
  } catch {
    log?.("warn", "celebration_read_failed", { form: "rsvp" });
    return fallback;
  }
}

/** Where the celebration happens: the meeting's own venue if it has one, else the club's usual venue. */
export function celebrationVenue(c: Celebration, settings: SiteSettings): { name: string; address: string } {
  if (c.venueOverride) return { name: c.venueOverride, address: "" };
  return { name: settings.venue.name, address: fullAddress(settings.venue) };
}

export function wishFromRow(row: GuestbookRow): Wish {
  return {
    id: row.id,
    name: row.display_name,
    relation: row.relation,
    message: row.message,
    createdAt: toIsoUtc(row.created_at),
  };
}
