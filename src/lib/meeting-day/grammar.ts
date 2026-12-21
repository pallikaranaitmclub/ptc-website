import type { GrammarRow, GrammarWord } from "./types";

/**
 * The Grammarian's report as plain text for WhatsApp: the word of the day,
 * who used it and how often, then the good use and to-improve notes per
 * speaker. Rows with nothing to say are left out.
 */
export const GRAMMAR_LIMITS = { word: 50, meaning: 200, example: 200, note: 300, usesMax: 99 } as const;

const times = (n: number) => (n === 1 ? "1 time" : `${n} times`);
const oneLine = (v: string) => v.replace(/\s*\n\s*/g, "; ");

export function grammarWhatsappText(meetingNumber: number, word: Pick<GrammarWord, "word" | "meaning" | "example"> | null, rows: readonly GrammarRow[]): string {
  const out = [`Grammarian's report, Meeting #${meetingNumber}`, ""];
  if (word) {
    out.push(`Word of the day: ${word.word}`);
    if (word.meaning) out.push(`Meaning: ${word.meaning}`);
    if (word.example) out.push(`Example: ${word.example}`);
  } else {
    out.push("Word of the day: not set yet.");
  }
  const used = rows.filter((r) => r.wordUses > 0);
  out.push("", "Used the word of the day:");
  out.push(...(used.length ? used.map((r) => `${r.name}: ${times(r.wordUses)}`) : ["Nobody yet."]));
  const good = rows.filter((r) => r.goodUse);
  if (good.length) out.push("", "Good use of language:", ...good.map((r) => `${r.name}: ${oneLine(r.goodUse!)}`));
  const improve = rows.filter((r) => r.toImprove);
  if (improve.length) out.push("", "To improve:", ...improve.map((r) => `${r.name}: ${oneLine(r.toImprove!)}`));
  return out.join("\n");
}
