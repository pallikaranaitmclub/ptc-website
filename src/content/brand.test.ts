import { describe, expect, it } from "vitest";
import { FOOTER_STATEMENT_1, FOOTER_STATEMENT_2, FOOTER_STATEMENTS } from "./brand";

// The approved wording, copied from the brief. These must never be reworded.
const EXPECTED_1 =
  'Toastmasters International® owns all Toastmasters trademarks and copyrights, including "Toastmaster," "Toastmasters," "Toastmasters International," and the "official emblem". All club, Area, Division, District, and region websites and social media channels are authorized to use these marks in the form and manner prescribed by the Toastmasters International Board of Directors. Information, photos, and all other materials posted are for the sole use of Toastmasters\' members, for Toastmasters business only. It is not to be used for solicitation or distribution of non-Toastmasters material or information.';
const EXPECTED_2 =
  "The information on this website is for the sole use of Toastmasters' members, for Toastmasters business only. It is not to be used for solicitation and distribution of non-Toastmasters material or information.";

describe("footer statements (AC1)", () => {
  it("statement 1 matches the approved text exactly", () => {
    expect(FOOTER_STATEMENT_1).toBe(EXPECTED_1);
  });

  it("statement 2 matches the approved text exactly", () => {
    expect(FOOTER_STATEMENT_2).toBe(EXPECTED_2);
  });

  it("exports both statements in order", () => {
    expect(FOOTER_STATEMENTS).toEqual([EXPECTED_1, EXPECTED_2]);
  });
});
