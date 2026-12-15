/**
 * Small rules both admin data layers share for website role slots
 * (20261216090000_site_role_booking.sql). The database checks them again.
 */
import { cleanRoleText } from "@/lib/roles/roles";
import { slotNameKey } from "@/lib/roles/site-booking";
import type { SlotHolder } from "./types";

/** The names to add: cleaned, each once, leaving out blanks and names the meeting has (case and spaces ignored). */
export function newSlotNames(existing: readonly string[], names: readonly string[]): string[] {
  const seen = new Set(existing.map(slotNameKey));
  const out: string[] = [];
  for (const raw of names) {
    const name = cleanRoleText(raw);
    if (name === "" || seen.has(slotNameKey(name))) continue;
    seen.add(slotNameKey(name));
    out.push(name);
  }
  return out;
}

/** The slot's holder columns: one person, one guest (name with spaces collapsed), or nobody. */
export function holderColumns(holder: SlotHolder): { person_id: string | null; guest_name: string | null } {
  if (holder === null) return { person_id: null, guest_name: null };
  if ("personId" in holder) return { person_id: holder.personId, guest_name: null };
  return { person_id: null, guest_name: holder.guestName.replace(/\s+/g, " ").trim() };
}
