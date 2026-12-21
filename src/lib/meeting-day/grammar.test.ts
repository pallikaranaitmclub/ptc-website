import { describe, expect, it } from "vitest";
import { grammarWhatsappText } from "./grammar";
import type { GrammarRow } from "./types";

const row = (name: string, wordUses: number, goodUse: string | null = null, toImprove: string | null = null): GrammarRow => ({
  rowKey: `slot:${name}`,
  entryId: null,
  name,
  wordUses,
  goodUse,
  toImprove,
  added: false,
});

describe("grammarWhatsappText", () => {
  it("lists the word, who used it, and the notes per speaker", () => {
    const text = grammarWhatsappText(
      130,
      { word: "Immerse", meaning: "To involve deeply", example: "She immersed herself in the book." },
      [row("Selvi Speaker", 2, "Vivid opening line\nGood pause"), row("Eswar Eval", 1, null, 'Said "basically" often'), row("Quiet Member", 0)],
    );
    expect(text).toBe(
      [
        "Grammarian's report, Meeting #130",
        "",
        "Word of the day: Immerse",
        "Meaning: To involve deeply",
        "Example: She immersed herself in the book.",
        "",
        "Used the word of the day:",
        "Selvi Speaker: 2 times",
        "Eswar Eval: 1 time",
        "",
        "Good use of language:",
        "Selvi Speaker: Vivid opening line; Good pause",
        "",
        "To improve:",
        'Eswar Eval: Said "basically" often',
      ].join("\n"),
    );
  });

  it("says so when there is no word and nobody used it", () => {
    expect(grammarWhatsappText(7, null, [row("A", 0)])).toBe(
      ["Grammarian's report, Meeting #7", "", "Word of the day: not set yet.", "", "Used the word of the day:", "Nobody yet."].join("\n"),
    );
  });

  it("leaves out an empty meaning and example", () => {
    expect(grammarWhatsappText(7, { word: "Resilient", meaning: null, example: null }, [])).toContain("Word of the day: Resilient\n\nUsed");
  });
});
