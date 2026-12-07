import { describe, expect, it, vi } from "vitest";
import { celebration as seed } from "@/content/seed";
import { FakeFormsBackend, FakeStore } from "@/lib/forms/backend/fake";
import { celebrationMeetingRow } from "@/lib/forms/backend/fake-seed";
import { runRsvp } from "@/lib/forms/celebration-pipeline";
import { getCelebration, getSiteSettings } from ".";
import type { CelebrationGuestJson } from "@/lib/forms/backend/types";
import { celebrationFromDoor, celebrationFromReader, celebrationVenue, wishFromRow } from "./celebration";

describe("getCelebration (seed)", () => {
  it("is Sunday 13 Dec 2026, 3:45 PM to 6:00 PM India time", async () => {
    const c = await getCelebration();
    expect(c.startsAt).toBe("2026-12-13T10:15:00.000Z");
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
    expect(c.meeting.isPendingConfirmation).toBe(false);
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
    starts_at: "2026-12-13T10:15:00+00:00",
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
        { person_id: "p1", full_name: "Test Guest", role_label: "Chief Guest", bio: "Bio", photo_path: null, phone: null, email: null, message: null },
      ],
    });
    expect(c.theme).toEqual({ isPlaceholder: false, value: "Test Theme" });
    expect(c.venueOverride).toBe("Test Grand Hall");
    expect(c.agenda).toEqual({ isPlaceholder: false, items: [{ time: "4:00 PM", title: "Welcome" }, { time: null, title: "Test item" }] });
    expect(c.chiefGuests).toEqual({ isPlaceholder: false, items: [{ name: "Test Guest", role: "Chief Guest", bio: "Bio" }] });
  });

  it("lists the leaders' messages: only guests with a message, in the door's order, with the photo the door allowed (L3)", () => {
    const g = (n: number, over: Partial<CelebrationGuestJson>): CelebrationGuestJson => ({
      person_id: `p${n}`,
      full_name: `Leader ${n} Test`,
      role_label: "Club Mentor",
      bio: null,
      photo_path: null,
      phone: null,
      email: null,
      message: null,
      ...over,
    });
    const c = celebrationFromDoor({
      ...door,
      chief_guests: [
        g(1, { role_label: "District Director", message: "First line\nSecond line\n", photo_path: "public-media/people/l1.jpg" }),
        g(2, {}),
        g(3, { role_label: "Program Quality Director", message: "<b>Not bold</b>" }),
      ],
    });
    expect(c.leaderMessages).toEqual([
      { name: "Leader 1 Test", role: "District Director", message: "First line\nSecond line", photoPath: "public-media/people/l1.jpg" },
      { name: "Leader 3 Test", role: "Program Quality Director", message: "<b>Not bold</b>", photoPath: null },
    ]);
    // the chief guests list is unchanged
    expect(c.chiefGuests.items.map((x) => x.name)).toEqual(["Leader 1 Test", "Leader 2 Test", "Leader 3 Test"]);
  });

  it("has no leaders' messages when none are given, and the seed never invents one", async () => {
    expect(celebrationFromDoor(door).leaderMessages).toEqual([]);
    expect((await getCelebration()).leaderMessages).toEqual([]);
  });

  it("uses the start as the end when the door has no end time", () => {
    expect(celebrationFromDoor({ ...door, ends_at: null }).endsAt).toBe("2026-12-13T10:15:00.000Z");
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

describe("celebrationFromReader: the database first, the seed only as a fallback (round 1, fix 11)", () => {
  const NOW = new Date("2026-12-02T05:30:00.000Z");
  const GATE = "test-gate-secret-not-real";
  // The published milestone meeting in the database has its real number, not the seed's guess.
  const store = () => new FakeStore(null, { meetings: [{ ...celebrationMeetingRow(), number: 103 }] });

  it("reads public_celebration() when the database answers", async () => {
    const backend = new FakeFormsBackend({ store: store(), gateSecret: GATE, now: () => NOW });
    const c = await celebrationFromReader(backend, seed);
    expect(c.meeting).toEqual({ number: 103, isPendingConfirmation: false });
    expect(c.title).toBe("100th Milestone Meeting");
    expect(c.startsAt).toBe(seed.startsAt);
  });

  it("falls back to the seed (number pending confirmation) with no reader, no row, or a failing read", async () => {
    const log = vi.fn();
    expect(await celebrationFromReader(null, seed, log)).toBe(seed);
    const empty = new FakeFormsBackend({ store: new FakeStore(), gateSecret: GATE, now: () => NOW });
    expect(await celebrationFromReader(empty, seed, log)).toBe(seed);
    const failing = { publicCelebration: async () => Promise.reject(new Error("network down")) };
    expect(await celebrationFromReader(failing, seed, log)).toBe(seed);
    expect(log).toHaveBeenCalledWith("warn", "celebration_read_failed", { form: "rsvp" });
    expect(seed.meeting).toEqual({ number: 100, isPendingConfirmation: false });
  });

  it("the RSVP is saved against the number read from the database", async () => {
    const s = store();
    const backend = new FakeFormsBackend({ store: s, gateSecret: GATE, now: () => NOW });
    const c = await celebrationFromReader(backend, seed);
    const config = {
      backend: "fake" as const,
      gateSecret: GATE,
      ipHashSalt: "test-salt-not-real",
      turnstileSecret: "1x0000000000000000000000000000000AA",
      supabase: null,
      mail: null,
      alertTo: null,
      alertFrom: null,
      fakeStoreFile: null,
      siteHostname: null,
    };
    const runtime = { ok: true as const, config, backend, mail: null, verifyTurnstile: async () => true };
    const raw = {
      full_name: "Meena Test",
      phone: "+91 90000 00003",
      email: "",
      attendee_type: "guest",
      party_size: "2",
      consent: "yes",
      company: "",
      "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX",
    };
    const result = await runRsvp(raw, { runtime, ip: "203.0.113.7", now: NOW, log: () => {} }, c.meeting.number);
    expect(result.status).toBe("success");
    expect(s.state.rsvps).toHaveLength(1);
    expect(s.state.rsvps[0].meeting_id).toBe(celebrationMeetingRow().id);
    // The seed's unconfirmed number would have been refused by the door.
    const wrong = await runRsvp(raw, { runtime, ip: "203.0.113.8", now: NOW, log: () => {} }, seed.meeting.number);
    expect(wrong.status).toBe("error");
  });
});
