import { describe, expect, it } from "vitest";
import { getCelebration, getHomeTestimonials, getNextMeeting, getSiteSettings, pickNextMeeting } from ".";
import type { Meeting } from "./types";

const meeting = (number: number, startsAt: string, endsAt: string): Meeting => ({
  number,
  startsAt,
  endsAt,
  theme: null,
});

const list: Meeting[] = [
  meeting(105, "2026-12-13T10:30:00.000Z", "2026-12-13T12:30:00.000Z"),
  meeting(103, "2026-11-29T10:30:00.000Z", "2026-11-29T12:30:00.000Z"),
  meeting(104, "2026-12-06T10:30:00.000Z", "2026-12-06T12:30:00.000Z"),
];

describe("pickNextMeeting (AC7)", () => {
  it("returns the earliest meeting that has not ended, whatever the input order", () => {
    expect(pickNextMeeting(list, new Date("2026-12-02T00:00:00.000Z"))?.number).toBe(104);
  });

  it("keeps a meeting that is in progress", () => {
    expect(pickNextMeeting(list, new Date("2026-12-06T11:00:00.000Z"))?.number).toBe(104);
  });

  it("moves on once a meeting has ended", () => {
    expect(pickNextMeeting(list, new Date("2026-12-06T12:30:00.000Z"))?.number).toBe(105);
  });

  it("returns null when every meeting has ended", () => {
    expect(pickNextMeeting(list, new Date("2027-01-01T00:00:00.000Z"))).toBeNull();
  });
});

describe("content getters", () => {
  it("getNextMeeting returns Meeting #104 on 2 Dec 2026", async () => {
    const next = await getNextMeeting(new Date("2026-12-02T00:00:00.000Z"));
    expect(next?.number).toBe(104);
    expect(next?.startsAt).toBe("2026-12-06T10:30:00.000Z");
    expect(next?.endsAt).toBe("2026-12-06T12:30:00.000Z");
  });

  it("getSiteSettings holds the approved guest contact", async () => {
    const settings = await getSiteSettings();
    expect(settings.contact.name).toBe("TM Guru R");
    expect(settings.contact.role).toBe("Vice President Membership");
    expect(settings.contact.phoneDigits).toBe("919159981834");
    expect(settings.contact.phoneDisplay).toBe("+91 91599 81834");
    expect(settings.contact.isPlaceholder).toBe(false);
  });

  it("getSiteSettings holds the approved venue", async () => {
    const settings = await getSiteSettings();
    expect(settings.venue.name).toBe("Little Millennium Preschool, Pallikaranai");
    expect(settings.venue.streetAddress).toBe("9-29, 5th Cross Street, Kamakoti Nagar");
    expect(JSON.stringify(settings)).not.toMatch(/IIT Colony|My Little University/);
  });

  it("getHomeTestimonials is marked as placeholder data", async () => {
    const t = await getHomeTestimonials();
    expect(t.isPlaceholder).toBe(true);
    expect(t.items.map((i) => i.name)).toEqual(["Priya Raman", "Arjun Menon", "Divya Natarajan"]);
  });

  it("getCelebration is the 100th Milestone Meeting at /100 on 13 Dec 2026", async () => {
    const c = await getCelebration();
    expect(c.title).toBe("100th Milestone Meeting");
    expect(c.path).toBe("/100");
    expect(c.date).toBe("2026-12-13");
    expect(c.details.isPlaceholder).toBe(true);
  });
});

describe("database read path", () => {
  it("meetingFromDoor turns a door row into a Meeting, with two hours when there is no end time", async () => {
    const { meetingFromDoor } = await import(".");
    expect(
      meetingFromDoor({ id: "x", number: 105, title: "Meeting #105", theme: null, starts_at: "2026-12-20T10:30:00+00:00", ends_at: null, kind: "regular", venue_override: null, poster_path: null, poster_alt_text: null }),
    ).toEqual({ number: 105, kind: "regular", startsAt: "2026-12-20T10:30:00.000Z", endsAt: "2026-12-20T12:30:00.000Z", theme: null, poster: null });
  });

  it("meetingFromDoor gives the poster only for a public-media path, with alt text", async () => {
    const { meetingFromDoor } = await import(".");
    const base = { id: "x", number: 105, title: "Meeting #105", theme: null, starts_at: "2026-12-20T10:30:00+00:00", ends_at: null, kind: "regular" as const, venue_override: null };
    expect(meetingFromDoor({ ...base, poster_path: "public-media/photos/105/p.webp", poster_alt_text: "Poster: Test theme" }, true).poster).toEqual({
      src: "/fake-media/public/public-media/photos/105/p.webp",
      alt: "Poster: Test theme",
    });
    expect(meetingFromDoor({ ...base, poster_path: "public-media/photos/105/p.webp", poster_alt_text: "  " }, true).poster).toEqual({
      src: "/fake-media/public/public-media/photos/105/p.webp",
      alt: "Poster for Meeting #105 of Pallikaranai Toastmasters Club",
    });
    expect(meetingFromDoor({ ...base, poster_path: "private-media/photos/105/p.webp", poster_alt_text: "Hidden" }, true).poster).toBeNull();
    expect(meetingFromDoor({ ...base, poster_path: null, poster_alt_text: null }, true).poster).toBeNull();
  });

  it("testimonialsFromDoor uses the database quotes, or null to keep the seed", async () => {
    const { testimonialsFromDoor } = await import(".");
    expect(testimonialsFromDoor([])).toBeNull();
    expect(testimonialsFromDoor([{ id: "t", person_id: "p", full_name: "Quote Test", photo_path: null, quote: "Hello", sort_order: 0, byline: "Founding member" }])).toEqual({
      isPlaceholder: false,
      items: [{ name: "Quote Test", quote: "Hello", photoPath: null, byline: "Founding member" }],
    });
  });

  it("testimonialsFromDoor keeps only a public-media photo", async () => {
    const { testimonialsFromDoor } = await import(".");
    const row = { id: "t", person_id: "p", full_name: "Quote Test", quote: "Hello", sort_order: 0, byline: null };
    expect(testimonialsFromDoor([{ ...row, photo_path: "public-media/people/q.jpg" }])?.items[0]?.photoPath).toBe("public-media/people/q.jpg");
    expect(testimonialsFromDoor([{ ...row, photo_path: "private-media/people/q.jpg" }])?.items[0]?.photoPath).toBeNull();
  });
});
