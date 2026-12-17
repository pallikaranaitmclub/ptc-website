import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { VisitorStats } from "@/lib/admin/types";
import { VisitorsView } from "./VisitorsView";

/** AC7 on /admin/visitors: the range picker, the tiles, the chart and the five tables, and the empty state. */

const day = (d: string, views: number, uniques: number) => ({ day: d, views, uniques });
const STATS: VisitorStats = {
  views: 7,
  uniques: 3,
  conversions: { guestRegistration: 1, contact: 1, rsvp: 1 },
  daily: [day("2026-11-30", 0, 0), day("2026-12-01", 1, 1), day("2026-12-02", 6, 2)],
  pages: [{ key: "/visit", views: 3, uniques: 2 }],
  sources: [{ key: "whatsapp", views: 1, uniques: 1 }],
  campaigns: [{ key: "dec-poster", views: 1, uniques: 1 }],
  devices: [{ key: "phone", views: 5, uniques: 1 }],
  countries: [{ key: "IN", views: 5, uniques: 1 }],
};
const EMPTY: VisitorStats = { ...STATS, views: 0, uniques: 0, conversions: { guestRegistration: 0, contact: 0, rsvp: 0 }, daily: [], pages: [], sources: [], campaigns: [], devices: [], countries: [] };

const render = (props: Parameters<typeof VisitorsView>[0]) => renderToStaticMarkup(createElement(VisitorsView, props)).replace(/<!-- -->/g, "");

describe("VisitorsView", () => {
  it("shows the range picker with the current range marked", () => {
    const html = render({ range: "7d", stats: STATS, error: null });
    for (const label of ["Last 7 days", "Last 30 days", "Last 90 days", "Last 12 months"]) expect(html).toContain(label);
    const links = html.match(/<a [^>]*>/g) ?? [];
    expect(links.filter((a) => a.includes('aria-current="page"'))).toEqual([expect.stringContaining('href="/admin/visitors?range=7d"')]);
    expect(links.some((a) => a.includes('href="/admin/visitors"'))).toBe(true);
  });

  it("shows the four tiles, the chart with a title and the five tables", () => {
    const html = render({ range: "30d", stats: STATS, error: null });
    expect(html).toMatch(/data-testid="tile-views".*>7</);
    expect(html).toMatch(/data-testid="tile-uniques".*>3</);
    expect(html).toMatch(/data-testid="tile-conversions".*>3</);
    expect(html).toContain("1 guest registrations, 1 contact messages, 1 RSVPs.");
    expect(html).toMatch(/data-testid="tile-rate".*>100%</);
    expect(html).toContain('role="img"');
    expect(html).toContain("<title");
    expect(html).toContain("Page views per day, last 30 days");
    expect(html).toContain("The busiest day was 2 December 2026 with 6 page views.");
    expect((html.match(/<rect /g) ?? []).length).toBe(3);
    for (const t of ["Top pages", "Where visits started", "Campaigns", "Devices", "Countries"]) expect(html).toContain(t);
    expect(html).toContain("WhatsApp");
    expect(html).toContain("Phone");
    expect(html).toContain("India");
    expect(html).toContain("dec-poster");
    expect(html).not.toContain("visitors-empty");
  });

  it("shows an empty state, and no tiles or chart, when nothing is counted yet", () => {
    const html = render({ range: "7d", stats: EMPTY, error: null });
    expect(html).toContain('data-testid="visitors-empty"');
    expect(html).toContain("No visits counted in the last 7 days yet.");
    expect(html).not.toContain("tile-views");
    expect(html).not.toContain('role="img"');
  });

  it("shows the error and nothing else when the counts could not be read", () => {
    const html = render({ range: "30d", stats: null, error: "Sorry, this is not working right now. Please try again in a few minutes." });
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("tile-views");
    expect(html).not.toContain("visitors-empty");
  });
});
