import { describe, expect, it } from "vitest";
import { GUEST_STAGE_LABELS, guestsThisMonth, parseStageFilter, stageDefaultDate } from "./stages";

/** Admin guest list helpers (spec "Guest invites and follow-up", pick 4). */

const g = (visitDate: string, stage: "registered" | "came" | "came_again" | "joined") => ({ visitDate, stage });

describe("guestsThisMonth", () => {
  it("counts guests whose visit date is in the current India month, by stage", () => {
    // 31 Dec 2026 20:00 UTC is already 1 Jan 2027 in India
    const now = new Date("2026-12-31T20:00:00Z");
    const rows = [g("2027-01-03", "registered"), g("2027-01-10", "came"), g("2027-01-31", "joined"), g("2026-12-27", "came"), g("2027-02-07", "registered")];
    expect(guestsThisMonth(rows, now)).toEqual({ month: "January 2027", total: 3, registered: 1, came: 1, came_again: 0, joined: 1 });
  });

  it("is all zero with no guests", () => {
    expect(guestsThisMonth([], new Date("2026-12-17T05:00:00Z"))).toEqual({ month: "December 2026", total: 0, registered: 0, came: 0, came_again: 0, joined: 0 });
  });
});

describe("parseStageFilter", () => {
  it("takes one of the four stages and nothing else", () => {
    expect(parseStageFilter("came")).toBe("came");
    expect(parseStageFilter("joined")).toBe("joined");
    expect(parseStageFilter(undefined)).toBeNull();
    expect(parseStageFilter("all")).toBeNull();
    expect(parseStageFilter(["came", "joined"])).toBeNull();
    expect(parseStageFilter("<script>")).toBeNull();
  });
});

describe("stageDefaultDate", () => {
  it("Came defaults to the visit date; later stages to today in India, never before the visit", () => {
    const now = new Date("2026-12-17T20:00:00Z"); // 18 Dec in India
    expect(stageDefaultDate("came", { visitDate: "2026-12-13", cameOn: null, cameAgainOn: null, joinedOn: null }, now)).toBe("2026-12-13");
    expect(stageDefaultDate("came", { visitDate: "2026-12-13", cameOn: "2026-12-06", cameAgainOn: null, joinedOn: null }, now)).toBe("2026-12-06");
    expect(stageDefaultDate("came_again", { visitDate: "2026-12-13", cameOn: "2026-12-13", cameAgainOn: null, joinedOn: null }, now)).toBe("2026-12-18");
    expect(stageDefaultDate("joined", { visitDate: "2027-01-03", cameOn: null, cameAgainOn: null, joinedOn: null }, now)).toBe("2027-01-03");
  });

  it("labels the stages in plain words", () => {
    expect(GUEST_STAGE_LABELS).toEqual({ registered: "Registered", came: "Came", came_again: "Came again", joined: "Joined" });
  });
});
