import { describe, expect, it } from "vitest";
import { buildVisitIcs, indiaTimeToUtc, isSunday, parseClockTime, upcomingSundays } from "./visit-dates";

describe("upcomingSundays", () => {
  it("starts at the next Sunday on a weekday", () => {
    // Wednesday 2 Dec 2026, 11:00 India time
    expect(upcomingSundays(new Date("2026-12-02T05:30:00Z"), "4:00 PM")).toEqual([
      "2026-12-06",
      "2026-12-13",
      "2026-12-20",
      "2026-12-27",
      "2027-01-03",
      "2027-01-10",
    ]);
  });

  it("counts today on a Sunday before 4:00 PM India time", () => {
    expect(upcomingSundays(new Date("2026-12-06T10:29:00Z"), "4:00 PM")[0]).toBe("2026-12-06");
  });

  it("skips today on a Sunday from 4:00 PM India time", () => {
    expect(upcomingSundays(new Date("2026-12-06T10:30:00Z"), "4:00 PM")[0]).toBe("2026-12-13");
  });

  it("uses the India date, not the UTC date", () => {
    // Saturday 20:00 UTC is Sunday 01:30 in India
    expect(upcomingSundays(new Date("2026-12-05T20:00:00Z"), "4:00 PM")[0]).toBe("2026-12-06");
  });
});

describe("time helpers", () => {
  it("parses clock times", () => {
    expect(parseClockTime("4:00 PM")).toBe(960);
    expect(parseClockTime("12:15 AM")).toBe(15);
    expect(() => parseClockTime("16:00")).toThrow();
  });

  it("turns India time into UTC", () => {
    expect(indiaTimeToUtc("2026-12-06", "4:00 PM").toISOString()).toBe("2026-12-06T10:30:00.000Z");
  });

  it("knows Sundays", () => {
    expect(isSunday("2026-12-06")).toBe(true);
    expect(isSunday("2026-12-07")).toBe(false);
    expect(isSunday("2026-02-30")).toBe(false);
    expect(isSunday("junk")).toBe(false);
  });
});

describe("buildVisitIcs (F2)", () => {
  const ics = buildVisitIcs({
    date: "2026-12-06",
    clubName: "Pallikaranai Toastmasters Club",
    startTime: "4:00 PM",
    endTime: "6:00 PM",
    arriveBy: "3:45 PM",
    venueName: "Little Millennium Preschool, Pallikaranai",
    address: "9-29, 5th Cross Street, Kamakoti Nagar, Pallikaranai, Chennai 600100",
    stamp: new Date("2026-12-02T06:00:00Z"),
  });

  it("is a calendar with one event at 10:30 to 12:30 UTC", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics).toContain("\r\nDTSTART:20261206T103000Z\r\n");
    expect(ics).toContain("\r\nDTEND:20261206T123000Z\r\n");
    expect(ics).toContain("\r\nDTSTAMP:20261202T060000Z\r\n");
    expect(ics.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
  });

  it("escapes commas and folds long lines", () => {
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain(
      "LOCATION:Little Millennium Preschool\\, Pallikaranai\\, 9-29\\, 5th Cross Street\\, Kamakoti Nagar\\, Pallikaranai\\, Chennai 600100",
    );
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
});
