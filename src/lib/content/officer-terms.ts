/**
 * ExCom term labels, as stored in officer_terms.term_label (the database
 * accepts four digits, a dash and two digits). Two kinds:
 * - a program year, "2026-27";
 * - a half-year term, for a club that elects twice a year: the year and the
 *   month it starts in, "2026-07" or "2027-01".
 * Sorted as text, newest first, both kinds fall in the right order.
 */

/** The half-year terms, by the month they start in, as the club names them. */
const HALF_YEARS: Record<string, string> = { "01": "January to July", "07": "July to December" };

function isProgramYear(value: string): boolean {
  const m = /^(\d{4})-(\d{2})$/.exec(value);
  return !!m && (Number(m[1]) + 1) % 100 === Number(m[2]);
}

function halfYear(value: string): string | null {
  const m = /^(\d{4})-(01|07)$/.exec(value);
  return m ? `${HALF_YEARS[m[2]]} ${m[1]}` : null;
}

export function isTermLabel(value: string): boolean {
  return isProgramYear(value) || halfYear(value) !== null;
}

/** The term as people read it: "January to July 2027" for "2027-01"; a program year stays "2026-27". */
export function termName(label: string): string {
  return isProgramYear(label) ? label : (halfYear(label) ?? label);
}
