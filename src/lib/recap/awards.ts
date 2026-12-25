import type { VoteCategory } from "@/lib/feedback/types";

/**
 * Vote winners as awards, copied from 20261226150000_best_tag_role_player.sql
 * (private.vote_award_title and private.award_vote_category): the title a
 * winner gets on the Wall of Fame, and which vote category a title typed by
 * an admin stands for.
 */
export const WALL_TITLES: Record<VoteCategory, string> = {
  best_speaker: "Best Speaker",
  best_evaluator: "Best Evaluator",
  best_table_topics: "Best Table Topics Speaker",
  best_role_player: "Best Role Player",
  best_tag_role_player: "Best TAG Role Player",
};

const CATEGORY_BY_TITLE = new Map<string, VoteCategory>([
  ["best speaker", "best_speaker"],
  ["best prepared speaker", "best_speaker"],
  ["best evaluator", "best_evaluator"],
  ["best table topics", "best_table_topics"],
  ["best table topics speaker", "best_table_topics"],
  ["best role player", "best_role_player"],
  ["best tag role player", "best_tag_role_player"],
]);

/** "best  Prepared speaker" -> best_speaker; any other award ("Best Smile") is null. */
export function awardVoteCategory(title: string): VoteCategory | null {
  return CATEGORY_BY_TITLE.get(title.replace(/\s+/g, " ").trim().toLowerCase()) ?? null;
}

/** A meeting's awards without those its recap already names as winners, so the meeting page says each once. */
export function awardsBeyondWinners<A extends { title: string; personName: string }>(
  awards: readonly A[],
  winners: readonly { category: VoteCategory; displayName: string | null }[],
): A[] {
  return awards.filter((a) => !winners.some((w) => w.displayName === a.personName && w.category === awardVoteCategory(a.title)));
}
