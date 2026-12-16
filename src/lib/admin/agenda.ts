/**
 * Small rules both admin data layers and the meeting screen share for the
 * agenda (20261217090000_meeting_agenda.sql). The database checks the plan again.
 */
import type { AgendaPlan, AgendaSlot } from "@/lib/roles/agenda";
import type { AdminRoleSlot } from "./types";

/**
 * A meeting's slots for the agenda, named for one audience:
 * "full" (the WhatsApp text for the member group, admin only): every booked
 *   person and every guest by name;
 * "public" (the LinkedIn text): as the website shows them, a person's name
 *   only with "Show this person on the website" on, a guest as "Guest".
 */
export function adminAgendaSlots(
  slots: readonly AdminRoleSlot[],
  people: readonly { id: string; consentProfile: boolean }[],
  audience: "full" | "public",
): AgendaSlot[] {
  const isPublic = new Set(people.filter((p) => p.consentProfile).map((p) => p.id));
  return slots.map((s) => {
    const booked = s.personId !== null || s.guestName !== null;
    let name: string | null = null;
    if (s.guestName !== null) name = audience === "full" ? s.guestName : "Guest";
    else if (s.personId !== null) name = audience === "full" || isPublic.has(s.personId) ? s.personName : null;
    return { id: s.id, roleName: s.roleName, booked, name, details: s.details };
  });
}

/** The plan without pairings whose slots the meeting no longer has (the database refuses those). */
export function keepKnownPairings(plan: AgendaPlan, slots: readonly Pick<AdminRoleSlot, "id">[]): AgendaPlan {
  const ids = new Set(slots.map((s) => s.id));
  return { ...plan, pairings: plan.pairings.filter((p) => ids.has(p.speaker) && ids.has(p.evaluator)) };
}
