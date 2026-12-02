import { describe, expect, it } from "vitest";
import { getCelebration, getSiteSettings } from ".";
import { celebrationFromDoor, celebrationVenue, wishFromRow } from "./celebration";

describe("getCelebration (seed)", () => {
  it("is Sunday 13 Dec 2026, 4:00 PM to 6:00 PM India time", async () => {
    const c = await getCelebration();
    expect(c.startsAt).toBe("2026-12-13T10:30:00.000Z");
    expect(c.endsAt).toBe("2026-12-13T12:30:00.000Z");
    expect(c.title).toBe("100th Milestone Meeting");
  });

  it("marks theme, agenda and chief guests as placeholders, with no invented names", async () => {
    const c = await getCelebration();
    expect(c.theme).toEqual({ isPlaceholder: true, value: null });
    expect(c.agenda.isPlaceholder).toBe(true);
    expect(c.agenda.items.length).toBeGreaterThan(0);
    expect(c.agenda.items.every((i) => i.title === null && i.time === null)).toBe(true);
    expect(c.chiefGuests.isPlaceholder).toBe(true);
    expect(c.chiefGuests.items.every((g) => g.name === null && g.bio === null)).toBe(true);
    expect(c.meeting.isPendingConfirmation).toBe(true);
  });

  it("uses the venue from the settings", async () => {
    const [c, s] = await Promise.all([getCelebration(), getSiteSettings()]);
    expect(celebrationVenue(c, s)).toEqual({
      name: "Little Millennium Preschool, Pallikaranai",
      address: "9-29, 5th Cross Street, Kamakoti Nagar, Pallikaranai, Chennai 600100",
    });
  });
});

describe("celebrationFromDoor: the database door can replace the seed", () => {
  const door = {
    id: "12000000-0000-4000-8000-000000000150",
    number: 100,
    title: "100th Milestone Meeting",
    theme: null,
    starts_at: "2026-12-13T10:30:00+00:00",
    ends_at: "2026-12-13T12:30:00+00:00",
    venue_override: null,
    agenda: [],
    chief_guests: [],
  };

  it("maps an unannounced meeting to placeholders, like the seed", async () => {
    const seed = await getCelebration();
    const c = celebrationFromDoor(door);
    expect(c.startsAt).toBe(seed.startsAt);
    expect(c.endsAt).toBe(seed.endsAt);
    expect(c.date).toBe("2026-12-13");
    expect(c.meeting).toEqual({ number: 100, isPendingConfirmation: false });
    expect(c.theme.isPlaceholder).toBe(true);
    expect(c.agenda.isPlaceholder).toBe(true);
    expect(c.chiefGuests.isPlaceholder).toBe(true);
  });

  it("maps an announced theme, agenda and chief guests", () => {
    const c = celebrationFromDoor({
      ...door,
      theme: "Test Theme",
      venue_override: "Test Grand Hall",
      agenda: [{ time: "4:00 PM", item: "Welcome" }, { item: "Test item" }, "junk"],
      chief_guests: [
        { person_id: "p1", full_name: "Test Guest", role_label: "Chief Guest", bio: "Bio", photo_path: null, phone: null, email: null },
      ],
    });
    expect(c.theme).toEqual({ isPlaceholder: false, value: "Test Theme" });
    expect(c.venueOverride).toBe("Test Grand Hall");
    expect(c.agenda).toEqual({ isPlaceholder: false, items: [{ time: "4:00 PM", title: "Welcome" }, { time: null, title: "Test item" }] });
    expect(c.chiefGuests).toEqual({ isPlaceholder: false, items: [{ name: "Test Guest", role: "Chief Guest", bio: "Bio" }] });
  });

  it("uses the start as the end when the door has no end time", () => {
    expect(celebrationFromDoor({ ...door, ends_at: null }).endsAt).toBe("2026-12-13T10:30:00.000Z");
  });
});

describe("wishFromRow", () => {
  it("keeps only what the page shows, as plain text", () => {
    expect(
      wishFromRow({
        id: "w1",
        display_name: "Test Name",
        message: "<b>hi</b>\nthere",
        relation: null,
        created_at: "2026-12-02T05:30:00+00:00",
      }),
    ).toEqual({ id: "w1", name: "Test Name", relation: null, message: "<b>hi</b>\nthere", createdAt: "2026-12-02T05:30:00.000Z" });
  });
});
