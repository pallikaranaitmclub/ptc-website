import { describe, expect, it } from "vitest";
import { celebration as seed, siteSettings } from "@/content/seed";
import { announcementLine, arriveByForMeeting, arriveByForSchedule, arriveByNote, celebrationTimeLabels, venueAndTimeLine } from "./wording";

// The page keeps "3:45 PM" on one line with a no-break space; compare as plain text.
const plain = (s: string | null) => s?.replace(/ /g, " ") ?? null;

const VENUE = "Little Millennium Preschool, Pallikaranai";
// 13 Dec 2026, 3:45 PM to 6:00 PM India time (club decision, 7 Dec 2026)
const MILESTONE = { startsAt: "2026-12-13T10:15:00.000Z", endsAt: "2026-12-13T12:30:00.000Z" };
// A regular Sunday, 4:00 PM to 6:00 PM India time
const REGULAR = { startsAt: "2026-12-20T10:30:00.000Z", endsAt: "2026-12-20T12:30:00.000Z" };

describe("celebrationTimeLabels: the meeting's own times, not the weekly schedule", () => {
  it("is 3:45 PM to 6:00 PM for the 100th Milestone Meeting seed", () => {
    const t = celebrationTimeLabels(seed);
    expect(plain(t.range)).toBe("3:45 PM to 6:00 PM");
    expect(plain(t.end)).toBe("6:00 PM");
    expect(siteSettings.schedule.startTime).toBe("4:00 PM"); // the weekly schedule is unchanged
  });

  it("follows the meeting's end time, whatever the weekly schedule says", () => {
    const t = celebrationTimeLabels({ startsAt: MILESTONE.startsAt, endsAt: "2026-12-13T12:45:00.000Z" });
    expect(plain(t.range)).toBe("3:45 PM to 6:15 PM");
    expect(plain(t.end)).toBe("6:15 PM");
  });

  it("keeps each time on one line", () => {
    const t = celebrationTimeLabels(MILESTONE);
    expect(t.range).toBe("3:45 PM to 6:00 PM");
    expect(t.end).toBe("6:00 PM");
  });
});

describe("arriveByNote", () => {
  it("is dropped when the arrive-by time is the meeting's start", () => {
    expect(arriveByNote("3:45 PM", MILESTONE.startsAt)).toBeNull();
  });

  it("is dropped when the arrive-by time is after the meeting's start", () => {
    expect(arriveByNote("4:00 PM", MILESTONE.startsAt)).toBeNull();
  });

  it("is kept when the arrive-by time is earlier than the start", () => {
    expect(plain(arriveByNote("3:45 PM", REGULAR.startsAt))).toBe("Please arrive by 3:45 PM.");
    expect(plain(arriveByNote("3:30 PM", MILESTONE.startsAt))).toBe("Please arrive by 3:30 PM.");
  });

  it("is dropped when no arrive-by time is set", () => {
    expect(arriveByNote("", REGULAR.startsAt)).toBeNull();
    expect(arriveByNote("   ", REGULAR.startsAt)).toBeNull();
  });

  it("is kept as written when the arrive-by time cannot be read as a clock time", () => {
    expect(arriveByNote("15 minutes early", REGULAR.startsAt)).toBe("Please arrive by 15 minutes early.");
  });
});

describe("venueAndTimeLine (What to expect on /100)", () => {
  it("shows 3:45 PM to 6:00 PM and no arrive-by sentence for the 100th Milestone Meeting", () => {
    const line = plain(venueAndTimeLine({ weekday: "Sunday", venueName: VENUE, arriveBy: "3:45 PM", ...MILESTONE }));
    expect(line).toBe(`At our usual Sunday venue, ${VENUE}, from 3:45 PM to 6:00 PM.`);
    expect(line).not.toMatch(/usual time|arrive by|4:00 PM/);
  });

  it("keeps the arrive-by sentence when the meeting starts later than it", () => {
    const line = plain(venueAndTimeLine({ weekday: "Sunday", venueName: VENUE, arriveBy: "3:45 PM", ...REGULAR }));
    expect(line).toBe(`At our usual Sunday venue, ${VENUE}, from 4:00 PM to 6:00 PM. Please arrive by 3:45 PM.`);
  });
});

describe("arriveByForMeeting (the home Next meeting card): the arrive-by time only when it is before the start", () => {
  it("is null when the meeting starts at the arrive-by time (the 100th Milestone Meeting, 3:45 PM)", () => {
    expect(arriveByForMeeting("3:45 PM", MILESTONE.startsAt)).toBeNull();
  });

  it("is null when the arrive-by time is after the start, or empty", () => {
    expect(arriveByForMeeting("4:00 PM", MILESTONE.startsAt)).toBeNull();
    expect(arriveByForMeeting("  ", REGULAR.startsAt)).toBeNull();
  });

  it("is the time, kept on one line, when it is earlier than the start", () => {
    expect(arriveByForMeeting("3:45 PM", REGULAR.startsAt)).toBe("3:45\u00a0PM");
  });

  it("is kept as written when it is not a clock time", () => {
    expect(arriveByForMeeting("15 minutes early", REGULAR.startsAt)).toBe("15 minutes early");
  });
});

describe("arriveByForSchedule (no meeting posted yet): compared with the weekly start time", () => {
  it("is the time when it is earlier than the weekly start", () => {
    expect(plain(arriveByForSchedule("3:45 PM", "4:00 PM"))).toBe("3:45 PM");
  });

  it("is null when it is not earlier than the weekly start", () => {
    expect(arriveByForSchedule("4:00 PM", "4:00 PM")).toBeNull();
    expect(arriveByForSchedule("", "4:00 PM")).toBeNull();
  });

  it("is kept when either time cannot be read", () => {
    expect(arriveByForSchedule("15 minutes early", "4:00 PM")).toBe("15 minutes early");
    expect(plain(arriveByForSchedule("3:45 PM", "after lunch"))).toBe("3:45 PM");
  });
});

describe("announcementLine", () => {
  const set = { theme: { isPlaceholder: false, value: "100* Not Out" }, agenda: { isPlaceholder: false, items: [] }, chiefGuests: { isPlaceholder: false, items: [] } };

  it("points down the page once everything is announced", () => {
    expect(announcementLine(set)).toBe("The theme, agenda and chief guests are below.");
  });

  it("names only what is still to come", () => {
    expect(announcementLine({ ...set, chiefGuests: { isPlaceholder: true, items: [] } })).toBe("The chief guests will be announced on this page.");
    expect(announcementLine({ ...set, theme: { isPlaceholder: false, value: " " }, agenda: { isPlaceholder: true, items: [] } })).toBe(
      "The theme and agenda will be announced on this page.",
    );
  });

  it("keeps the original line when nothing is announced", () => {
    expect(announcementLine(seed)).toBe("The theme, agenda and chief guests will be announced on this page.");
  });
});
