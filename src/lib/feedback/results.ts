import { VOTE_CATEGORIES, type VoteCategory, type VoteResult } from "./types";

export type CategoryTally = {
  category: VoteCategory;
  total: number;
  /** The first of the most-voted candidates; null with no votes. */
  leaderId: string | null;
  /** Two or more candidates share the most votes. */
  tie: boolean;
  rows: (VoteResult & { leading: boolean })[];
};

/** member_vote_results grouped for the host screen: most votes first, ties flagged so the TMOD breaks them by hand. */
export function tallies(results: VoteResult[]): CategoryTally[] {
  return VOTE_CATEGORIES.flatMap((category) => {
    const rows = results.filter((r) => r.category === category).sort((a, b) => b.votes - a.votes);
    if (rows.length === 0) return [];
    const top = rows[0].votes;
    const leading = top > 0 ? rows.filter((r) => r.votes === top).length : 0;
    return [
      {
        category,
        total: rows.reduce((s, r) => s + r.votes, 0),
        leaderId: top > 0 ? rows[0].candidateId : null,
        tie: leading > 1,
        rows: rows.map((r) => ({ ...r, leading: top > 0 && r.votes === top })),
      },
    ];
  });
}
