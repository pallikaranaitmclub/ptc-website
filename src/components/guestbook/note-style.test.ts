import { describe, expect, it } from "vitest";
import { NOTE_INKS, noteStyle } from "./note-style";

describe("noteStyle", () => {
  it("gives the same wish the same tilt and ink every time", () => {
    expect(noteStyle("a1b2c3")).toEqual(noteStyle("a1b2c3"));
  });

  it("keeps the tilt small, between -2 and 2 degrees", () => {
    for (const id of ["", "x", "00000000-0000-0000-0000-000000000000", "zzzzzzzz", "🎉🎉"]) {
      const { tilt } = noteStyle(id);
      expect(tilt).toBeGreaterThanOrEqual(-2);
      expect(tilt).toBeLessThanOrEqual(2);
    }
  });

  it("only uses brand inks that pass AA on white", () => {
    expect(NOTE_INKS).toEqual(["#004165", "#772432", "#1f2933"]);
    for (let i = 0; i < 50; i++) expect(NOTE_INKS).toContain(noteStyle(`wish-${i}`).ink);
  });

  it("spreads wishes across tilts and inks", () => {
    const styles = Array.from({ length: 30 }, (_, i) => noteStyle(`wish-${i}`));
    expect(new Set(styles.map((s) => s.tilt)).size).toBeGreaterThan(2);
    expect(new Set(styles.map((s) => s.ink)).size).toBe(NOTE_INKS.length);
  });
});
