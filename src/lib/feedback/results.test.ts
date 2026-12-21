import { describe, expect, it } from "vitest";
import { tallies } from "./results";
import type { VoteResult } from "./types";

const r = (category: VoteResult["category"], name: string, votes: number): VoteResult => ({ category, candidateId: `${category}-${name}`, name, personId: null, votes, notInTime: false });

describe("tallies", () => {
  it("groups by category in the fixed order, leader first, and flags a tie at the top", () => {
    const t = tallies([r("best_evaluator", "Eva Test", 2), r("best_speaker", "Ann Test", 3), r("best_speaker", "Bob Test", 3), r("best_speaker", "Cy Test", 1)]);
    expect(t.map((c) => c.category)).toEqual(["best_speaker", "best_evaluator"]);
    expect(t[0]).toMatchObject({ tie: true, leaderId: "best_speaker-Ann Test", total: 7 });
    expect(t[0].rows.map((x) => x.leading)).toEqual([true, true, false]);
    expect(t[1]).toMatchObject({ tie: false, leaderId: "best_evaluator-Eva Test" });
  });

  it("no votes is no leader and no tie", () => {
    const [c] = tallies([r("best_role_player", "A Test", 0), r("best_role_player", "B Test", 0)]);
    expect(c).toMatchObject({ tie: false, leaderId: null, total: 0 });
    expect(c.rows.every((x) => !x.leading)).toBe(true);
  });
});
