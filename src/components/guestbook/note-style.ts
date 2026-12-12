/** Ink colours for wish notes: loyal-blue, true-maroon and ink, all AA on white (DESIGN.md 2). */
export const NOTE_INKS = ["#004165", "#772432", "#1f2933"] as const;

const TILTS = [-2, -1.25, -0.5, 0.5, 1.25, 2] as const;

/** A small, steady tilt and an ink for a wish, worked out from its id so a note never jumps between visits. */
export function noteStyle(id: string): { tilt: number; ink: (typeof NOTE_INKS)[number] } {
  let h = 0;
  for (const ch of id) h = (h * 31 + (ch.codePointAt(0) ?? 0)) % 9973;
  return { tilt: TILTS[h % TILTS.length], ink: NOTE_INKS[Math.floor(h / TILTS.length) % NOTE_INKS.length] };
}
