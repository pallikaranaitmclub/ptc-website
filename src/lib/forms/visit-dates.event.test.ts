import { describe, expect, it } from "vitest";
import { buildEventIcs, buildVisitIcs } from "./visit-dates";

describe("buildEventIcs: the shared calendar builder behind /visit", () => {
  it("builds the same file buildVisitIcs did", () => {
    const stamp = new Date("2026-12-02T06:00:00Z");
    const visit = buildVisitIcs({
      date: "2026-12-06",
      clubName: "Pallikaranai Toastmasters Club",
      startTime: "4:00 PM",
      endTime: "6:00 PM",
      arriveBy: "3:45 PM",
      venueName: "Little Millennium Preschool, Pallikaranai",
      address: "9-29, 5th Cross Street, Kamakoti Nagar, Pallikaranai, Chennai 600100",
      stamp,
    });
    const event = buildEventIcs({
      uid: "guest-visit-2026-12-06@pallikaranai-toastmasters-club",
      prodName: "Pallikaranai Toastmasters Club",
      summary: "Pallikaranai Toastmasters Club meeting (guest visit)",
      location: "Little Millennium Preschool, Pallikaranai, 9-29, 5th Cross Street, Kamakoti Nagar, Pallikaranai, Chennai 600100",
      description: "Please arrive by 3:45 PM. The meeting runs 4:00 PM to 6:00 PM India time.",
      start: new Date("2026-12-06T10:30:00Z"),
      end: new Date("2026-12-06T12:30:00Z"),
      stamp,
    });
    expect(event).toBe(visit);
  });
});
