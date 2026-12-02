import { afterEach, describe, expect, it } from "vitest";
import { formatCalendarDate, formatInIndia } from "./datetime";

const ORIGINAL_TZ = process.env.TZ;

afterEach(() => {
  process.env.TZ = ORIGINAL_TZ;
});

// 10:30 UTC is 4:00 PM in India (UTC+5:30).
const MEETING_START = "2026-12-06T10:30:00.000Z";
// 20:00 UTC on 5 Dec is already 1:30 AM on 6 Dec in India.
const LATE_NIGHT_UTC = "2026-12-05T20:00:00.000Z";

describe("formatInIndia (AC7)", () => {
  for (const tz of ["UTC", "America/Los_Angeles", "Asia/Tokyo", "Pacific/Kiritimati", "Asia/Kolkata"]) {
    it(`formats in Asia/Kolkata when the machine runs in ${tz}`, () => {
      process.env.TZ = tz;
      expect(formatInIndia(MEETING_START, "date")).toBe("Sunday, 6 December 2026");
      expect(formatInIndia(MEETING_START, "time")).toBe("4:00 PM");
      expect(formatInIndia(LATE_NIGHT_UTC, "date")).toBe("Sunday, 6 December 2026");
      expect(formatInIndia(LATE_NIGHT_UTC, "time")).toBe("1:30 AM");
    });
  }

  it("formats a short date", () => {
    expect(formatInIndia(MEETING_START, "shortDate")).toBe("6 Dec 2026");
  });

  it("formats a time range with 'to'", () => {
    expect(formatInIndia(MEETING_START, "time", "2026-12-06T12:30:00.000Z")).toBe("4:00 PM to 6:00 PM");
  });

  it("rejects a string that is not an ISO UTC instant", () => {
    expect(() => formatInIndia("6 Dec 2026", "date")).toThrow(/ISO/);
    expect(() => formatInIndia("2026-12-06T16:00:00", "date")).toThrow(/ISO/);
  });
});

describe("formatCalendarDate", () => {
  for (const tz of ["UTC", "America/Los_Angeles", "Pacific/Kiritimati"]) {
    it(`formats a YYYY-MM-DD date the same way in ${tz}`, () => {
      process.env.TZ = tz;
      expect(formatCalendarDate("2026-12-13")).toBe("Sunday, 13 December 2026");
      expect(formatCalendarDate("2024-10-01", "monthYear")).toBe("October 2024");
      expect(formatCalendarDate("2024-10-01", "dayMonthYear")).toBe("1 October 2024");
    });
  }

  it("rejects a value that is not YYYY-MM-DD", () => {
    expect(() => formatCalendarDate("13 Dec 2026")).toThrow(/YYYY-MM-DD/);
  });
});
