import { afterEach, describe, expect, it, vi } from "vitest";
import { siteSettings } from "@/content/seed";
import { loadHomeData, toMeetingView } from "./load";

const plain = (s: string | null | undefined) => s?.replace(/ /g, " ") ?? null;

// The 100th Milestone Meeting starts at 3:45 PM, the usual arrive-by time (club decision, 7 Dec 2026).
const MILESTONE = { number: 100, startsAt: "2026-12-13T10:15:00.000Z", endsAt: "2026-12-13T12:30:00.000Z", theme: null };
const REGULAR = { number: 104, startsAt: "2026-12-06T10:30:00.000Z", endsAt: "2026-12-06T12:30:00.000Z", theme: null };

describe("the home Next meeting card shows the meeting's own times", () => {
  it("a meeting that starts at 3:45 PM shows 3:45 PM to 6:00 PM and no arrive-by time", () => {
    const view = toMeetingView(MILESTONE, siteSettings);
    expect(plain(view.time)).toBe("3:45 PM to 6:00 PM");
    expect(view.arriveBy).toBeNull();
  });

  it("a 4:00 PM meeting keeps Arrive by 3:45 PM", () => {
    const view = toMeetingView(REGULAR, siteSettings);
    expect(plain(view.time)).toBe("4:00 PM to 6:00 PM");
    expect(plain(view.arriveBy)).toBe("3:45 PM");
  });
});

describe("loadHomeData", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("on the test clock (2 Dec 2026) shows Meeting #104 with its arrive-by time", async () => {
    vi.stubEnv("PTC_TEST_NOW", "2026-12-02T05:30:00.000Z");
    const data = await loadHomeData();
    expect(data.nextMeeting?.label).toBe("Meeting #104");
    expect(plain(data.nextMeeting?.arriveBy)).toBe("3:45 PM");
  });

  it("with no meeting posted, compares the arrive-by time with the weekly start", async () => {
    vi.stubEnv("PTC_TEST_NOW", "2027-06-01T05:30:00.000Z");
    const data = await loadHomeData();
    expect(data.nextMeeting).toBeNull();
    expect(plain(data.scheduleArriveBy)).toBe("3:45 PM");
  });
});

describe("the President's photo on the home page (L4)", () => {
  it("is none without officer terms from the database; the message then shows on its own", async () => {
    const data = await loadHomeData();
    expect(data.presidentPortrait).toBeNull();
  });
});
