import { describe, expect, it } from "vitest";
import { getCelebration, getSiteSettings } from "@/lib/content";
import { buildCelebrationIcs, celebrationEventJsonLd, toIndiaOffset } from "./seo";

describe("toIndiaOffset", () => {
  it("writes a UTC instant as India time with +05:30", () => {
    expect(toIndiaOffset("2026-12-13T10:30:00.000Z")).toBe("2026-12-13T16:00:00+05:30");
    expect(toIndiaOffset("2026-12-13T19:00:00Z")).toBe("2026-12-14T00:30:00+05:30");
  });
});

describe("celebration calendar file (H3)", () => {
  it("is one event, 10:15 to 12:30 UTC (3:45 PM to 6:00 PM India time) on 13 Dec, at the venue", async () => {
    const [c, s] = await Promise.all([getCelebration(), getSiteSettings()]);
    const ics = buildCelebrationIcs(c, s, new Date("2026-12-02T06:00:00Z"));
    const unfolded = ics.replace(/\r\n /g, "");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(unfolded).toContain("\r\nDTSTART:20261213T101500Z\r\n");
    expect(unfolded).toContain("\r\nDTEND:20261213T123000Z\r\n");
    expect(unfolded).toContain("\r\nSUMMARY:100th Milestone Meeting\\, Pallikaranai Toastmasters Club\r\n");
    expect(unfolded).toContain(
      "LOCATION:Little Millennium Preschool\\, Pallikaranai\\, 9-29\\, 5th Cross Street\\, Kamakoti Nagar\\, Pallikaranai\\, Chennai 600100",
    );
    expect(unfolded).toContain("UID:meeting-100@pallikaranai-toastmasters-club");
    expect(unfolded).toContain("runs 3:45 PM to 6:00 PM India time.");
    expect((ics.match(/BEGIN:VEVENT/g) ?? []).length).toBe(1);
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
});

describe("Event JSON-LD (H10)", () => {
  it("describes a scheduled, in-person event organised by the club", async () => {
    const [c, s] = await Promise.all([getCelebration(), getSiteSettings()]);
    const ld = celebrationEventJsonLd(c, s, "https://example.org");
    expect(ld).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Event",
      name: "100th Milestone Meeting",
      startDate: "2026-12-13T15:45:00+05:30",
      endDate: "2026-12-13T18:00:00+05:30",
      eventStatus: "https://schema.org/EventScheduled",
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      url: "https://example.org/100",
      image: ["https://example.org/100/opengraph-image"],
      location: {
        "@type": "Place",
        name: "Little Millennium Preschool, Pallikaranai",
        address: {
          "@type": "PostalAddress",
          streetAddress: "9-29, 5th Cross Street, Kamakoti Nagar",
          addressLocality: "Pallikaranai, Chennai",
          postalCode: "600100",
          addressCountry: "IN",
        },
      },
      organizer: { "@type": "Organization", "@id": "https://example.org/#organization", name: "Pallikaranai Toastmasters Club", url: "https://example.org/" },
    });
    expect(ld.description).toContain("Sunday, 13 December 2026, 3:45 PM to 6:00 PM India time");
    expect(JSON.stringify(ld)).not.toMatch(/performer|offers/);
  });
});
