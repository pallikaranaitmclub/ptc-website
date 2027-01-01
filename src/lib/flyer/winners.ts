/**
 * The winners flyer (1 Jan 2027): the picture and caption for after a
 * meeting. Pure functions. Winners come from public_awards, which has both
 * the saved vote winners and the awards added by hand, and only people with
 * the "Show this person on the website" switch.
 */
import { formatInIndia } from "@/lib/datetime";
import { VOTE_CATEGORIES } from "@/lib/feedback/types";
import { awardVoteCategory } from "@/lib/recap/awards";
import { cleanRoleText } from "@/lib/roles/roles";

/** As many as fit on the picture. */
export const MAX_WINNERS = 10;

export type Winner = { title: string; name: string };

export type WinnersFlyer = {
  number: number;
  theme: string | null;
  date: string;
  /** In voting order, then any other award. */
  winners: Winner[];
  venueName: string;
  clubName: string;
  visitUrl: string;
  /** What is left out and why, in plain words. */
  gaps: string[];
};

export type WinnersInput = {
  number: number;
  startsAt: string;
  theme: string | null;
  awards: Winner[];
  /** Titles of awards the website does not show: a guest, a name that is not allowed, or a draft. */
  hidden: string[];
  venueName: string;
  clubName: string;
  siteUrl: string;
};

const order = (title: string) => {
  const c = awardVoteCategory(title);
  return c ? VOTE_CATEGORIES.indexOf(c) : VOTE_CATEGORIES.length;
};

export function buildWinnersFlyer(input: WinnersInput): WinnersFlyer {
  const all = input.awards.map((a) => ({ title: cleanRoleText(a.title), name: cleanRoleText(a.name) })).sort((a, b) => order(a.title) - order(b.title) || a.title.localeCompare(b.title));
  const gaps = [...new Set(input.hidden.map(cleanRoleText))]
    .sort((a, b) => order(a) - order(b))
    .map((t) => `${t}: a winner is left out. They are a guest, their name is not allowed on the website, or the award is a draft.`);
  if (all.length > MAX_WINNERS) gaps.push(`Only the first ${MAX_WINNERS} of ${all.length} awards fit on the flyer.`);
  return {
    number: input.number,
    theme: input.theme?.trim() ? cleanRoleText(input.theme) : null,
    date: formatInIndia(input.startsAt, "date"),
    winners: all.slice(0, MAX_WINNERS),
    venueName: input.venueName,
    clubName: input.clubName,
    visitUrl: `${input.siteUrl}/visit`,
    gaps,
  };
}

export const winnersHeadline = (f: Pick<WinnersFlyer, "winners">) => (f.winners.length === 1 ? "Congratulations to our winner" : "Congratulations to our winners");

/** The WhatsApp caption (bold with *). */
export function winnersCaption(f: WinnersFlyer): string {
  return [
    `🏆 *${winnersHeadline(f)}!*`,
    "",
    f.theme ? `✨ *Meeting #${f.number}: "${f.theme}"*` : `✨ *Meeting #${f.number}*`,
    `📅 ${f.date}`,
    "",
    ...f.winners.map((w) => `🏅 ${w.title}: *${w.name}*`),
    "",
    `👏 Well done from all of us at ${f.clubName}.`,
    "",
    "👉 Want to join us next time? Guest visits are free.",
    `Register here: ${f.visitUrl}`,
  ].join("\n");
}

export const winnersFileName = (number: number) => `meeting-${number}-winners.png`;
