/** The club's saved Table Topics questions (supabase/migrations/20261226140000_table_topics_questions.sql). Not the public practice topics. */

export const SAVED_QUESTION_MAX = 300;

export type SavedQuestion = {
  id: string;
  question: string;
  /** YYYY-MM-DD, the India date it was saved or asked. */
  askedOn: string;
  /** The member added it, or is an admin. */
  canRemove: boolean;
};

const BAD_CHARS = /[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

/** Spaces tidied as member_add_table_topics_question does; null when blank, too long or with characters the table refuses. */
export function cleanQuestion(raw: string): string | null {
  const v = raw.replace(/[ \t\r\n]+/g, " ").trim();
  return v === "" || [...v].length > SAVED_QUESTION_MAX || BAD_CHARS.test(v) ? null : v;
}

/** One group per date, in the order given (newest first). */
export function groupByDate(questions: SavedQuestion[]): { askedOn: string; items: SavedQuestion[] }[] {
  const groups = new Map<string, SavedQuestion[]>();
  for (const q of questions) groups.set(q.askedOn, [...(groups.get(q.askedOn) ?? []), q]);
  return [...groups.entries()].map(([askedOn, items]) => ({ askedOn, items }));
}
