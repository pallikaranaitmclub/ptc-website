import { describe, expect, it } from "vitest";
import { VOTE_CATEGORIES } from "@/lib/feedback/types";
import { awardsBeyondWinners, awardVoteCategory, WALL_TITLES } from "./awards";

describe("vote winners as awards", () => {
  it("every category's Wall of Fame title reads back as that category", () => {
    for (const c of VOTE_CATEGORIES) expect(awardVoteCategory(WALL_TITLES[c])).toBe(c);
  });

  it("knows the spellings admins use, and leaves other awards alone", () => {
    expect(awardVoteCategory("  best  Prepared speaker ")).toBe("best_speaker");
    expect(awardVoteCategory("Best Table Topics")).toBe("best_table_topics");
    expect(awardVoteCategory("Best TAG role player")).toBe("best_tag_role_player");
    expect(awardVoteCategory("Humorous Speech Contest, club level, 1st place")).toBeNull();
  });

  it("the meeting page drops only the awards its winners already show", () => {
    const award = (title: string, personName: string) => ({ title, personName });
    const awards = [award("Best Speaker", "Asha Test"), award("Best Speaker", "Bala Test"), award("Best Smile", "Asha Test")];
    const winners = [
      { category: "best_speaker" as const, displayName: "Asha Test" },
      { category: "best_evaluator" as const, displayName: null },
    ];
    expect(awardsBeyondWinners(awards, winners)).toEqual([awards[1], awards[2]]);
    expect(awardsBeyondWinners(awards, [])).toEqual(awards);
  });
});
