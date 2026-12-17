import { describe, expect, it } from "vitest";
import { FakeStore, type FakeSiteVisitRow } from "@/lib/forms/backend/fake";
import { FakeAdminData } from "./fake-data";
import { FAKE_ADMIN, FAKE_MEMBER } from "./fake-users";
import { isAdminError } from "./types";
import { conversionRate, countryLabel, deviceLabel, parseRange, rangeDates, sourceLabel, totalConversions, VISITOR_RANGES } from "./visitors";

// 11:00 AM India time on 2 Dec 2026
const NOW = new Date("2026-12-02T05:30:00.000Z");
const code = (c: string) => c.repeat(32);

function row(over: Partial<FakeSiteVisitRow>): FakeSiteVisitRow {
  return {
    occurred_at: NOW.toISOString(),
    kind: "view",
    visitor_code: code("d"),
    path: "/",
    referrer_host: null,
    source: null,
    utm_source: null,
    utm_medium: null,
    utm_campaign: null,
    device: "phone",
    country: "IN",
    ...over,
  };
}

const DAY = 86_400_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

// The same rows as supabase/tests/22_visitor_stats_test.sql, so the fake and the SQL agree.
const ROWS: FakeSiteVisitRow[] = [
  row({ path: "/", referrer_host: "google.com", source: "google" }),
  row({ path: "/visit" }),
  row({ path: "/meetings" }),
  row({ path: "/visit" }),
  row({ path: "/faq" }),
  row({ visitor_code: code("e"), path: "/visit", source: "whatsapp", utm_source: "whatsapp", utm_medium: "social", utm_campaign: "dec-poster", device: "desktop", country: "AE" }),
  row({ occurred_at: ago(DAY), visitor_code: code("f"), path: "/", source: "direct", device: "tablet", country: null }),
  row({ kind: "guest_registration", path: null, device: null, country: null }),
  row({ kind: "contact", visitor_code: code("e"), path: null, device: null, country: null }),
  row({ kind: "rsvp", visitor_code: code("e"), path: null, device: null, country: null }),
  row({ occurred_at: ago(40 * DAY), visitor_code: code("9"), path: "/old", source: "direct" }),
];

function setup(rows: FakeSiteVisitRow[] = ROWS) {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }],
    site_visits: rows,
  });
  return { admin: new FakeAdminData(store, FAKE_ADMIN.id, () => NOW), member: new FakeAdminData(store, FAKE_MEMBER.id, () => NOW) };
}

describe("ranges", () => {
  it("offers 7 days, 30 days, 90 days and 12 months; 30 days by default", () => {
    expect(VISITOR_RANGES.map((r) => r.label)).toEqual(["7 days", "30 days", "90 days", "12 months"]);
    expect(parseRange(undefined)).toBe("30d");
    expect(parseRange("nonsense")).toBe("30d");
    expect(parseRange("7d")).toBe("7d");
    expect(parseRange("12m")).toBe("12m");
  });

  it("counts back from today's India date, today included", () => {
    // 23:30 UTC on 1 Dec is 5:00 AM on 2 Dec in India
    const late = new Date("2026-12-01T23:30:00.000Z");
    expect(rangeDates("7d", late)).toEqual({ from: "2026-11-26", to: "2026-12-02" });
    expect(rangeDates("30d", NOW)).toEqual({ from: "2026-11-03", to: "2026-12-02" });
    expect(rangeDates("12m", NOW)).toEqual({ from: "2025-12-03", to: "2026-12-02" });
  });
});

describe("labels and sums", () => {
  it("names sources, devices and countries in plain words", () => {
    expect(sourceLabel("whatsapp")).toBe("WhatsApp");
    expect(sourceLabel("linkedin")).toBe("LinkedIn");
    expect(sourceLabel("direct")).toBe("Direct");
    expect(deviceLabel("phone")).toBe("Phone");
    expect(countryLabel("IN")).toBe("India");
    expect(countryLabel("ZZ")).toBe("ZZ");
  });

  it("conversion rate is conversions over unique visitors, null with no visitors", () => {
    const stats = { uniques: 3, conversions: { guestRegistration: 1, contact: 1, rsvp: 1 } };
    expect(totalConversions(stats)).toBe(3);
    expect(conversionRate(stats)).toBe(100);
    expect(conversionRate({ uniques: 8, conversions: { guestRegistration: 1, contact: 0, rsvp: 0 } })).toBe(12.5);
    expect(conversionRate({ uniques: 0, conversions: { guestRegistration: 1, contact: 0, rsvp: 0 } })).toBeNull();
  });
});

describe("FakeAdminData.visitorStats mirrors admin_visitor_stats", () => {
  it("sums views, daily uniques, conversions and the top tables for the range", async () => {
    const { admin } = setup();
    const s = await admin.visitorStats("2026-11-26", "2026-12-02");
    expect(s.views).toBe(7);
    expect(s.uniques).toBe(3); // visitor d: 5 pages, one unique
    expect(s.conversions).toEqual({ guestRegistration: 1, contact: 1, rsvp: 1 });
    expect(s.daily).toHaveLength(7);
    expect(s.daily[6]).toEqual({ day: "2026-12-02", views: 6, uniques: 2 });
    expect(s.daily[5]).toEqual({ day: "2026-12-01", views: 1, uniques: 1 });
    expect(s.daily[0]).toEqual({ day: "2026-11-26", views: 0, uniques: 0 });
    expect(s.pages[0]).toEqual({ key: "/visit", views: 3, uniques: 2 });
    expect(s.sources).toEqual([
      { key: "direct", views: 1, uniques: 1 },
      { key: "google", views: 1, uniques: 1 },
      { key: "whatsapp", views: 1, uniques: 1 },
    ]);
    expect(s.campaigns).toEqual([{ key: "dec-poster", views: 1, uniques: 1 }]);
    expect(s.devices[0]).toEqual({ key: "phone", views: 5, uniques: 1 });
    expect(s.countries).toEqual([
      { key: "IN", views: 5, uniques: 1 },
      { key: "AE", views: 1, uniques: 1 },
    ]);
  });

  it("lists at most 10 rows per table", async () => {
    const { admin } = setup(Array.from({ length: 12 }, (_, i) => row({ path: `/p${i}` })));
    expect((await admin.visitorStats("2026-12-02", "2026-12-02")).pages).toHaveLength(10);
  });

  it("uses India dates: 23:59 and 00:01 India time are two days", async () => {
    const { admin } = setup([row({ occurred_at: "2026-12-01T18:29:00.000Z" }), row({ occurred_at: "2026-12-01T18:31:00.000Z" })]);
    expect((await admin.visitorStats("2026-12-01", "2026-12-02")).daily).toEqual([
      { day: "2026-12-01", views: 1, uniques: 1 },
      { day: "2026-12-02", views: 1, uniques: 1 },
    ]);
  });

  it("an empty range gives zeros and empty lists", async () => {
    const { admin } = setup([]);
    const s = await admin.visitorStats("2026-12-01", "2026-12-02");
    expect(s).toMatchObject({ views: 0, uniques: 0, pages: [], sources: [], campaigns: [], devices: [], countries: [] });
  });

  it("refuses a non-admin, and a range that is backwards or over 370 days", async () => {
    const { admin, member } = setup();
    const code = async (p: Promise<unknown>) => p.then(() => "none", (e) => (isAdminError(e) ? e.code : "other"));
    expect(await code(member.visitorStats("2026-11-26", "2026-12-02"))).toBe("not_allowed");
    expect(await code(admin.visitorStats("2026-12-02", "2026-12-01"))).toBe("invalid");
    expect(await code(admin.visitorStats("2025-01-01", "2026-12-02"))).toBe("invalid");
  });
});
