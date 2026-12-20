import { describe, expect, it } from "vitest";
import { rateUrlFor, roomUrl, roomWhatsappText } from "./links";

describe("room links", () => {
  it("is <site>/m/<code>, with a tab when asked", () => {
    expect(roomUrl("https://example.org", "0123456789abcdef")).toBe("https://example.org/m/0123456789abcdef");
    expect(roomUrl("https://example.org/", "0123456789abcdef", "rate")).toBe("https://example.org/m/0123456789abcdef?tab=rate");
  });

  it("the WhatsApp text names the meeting and the three things to do, with no em dash", () => {
    const t = roomWhatsappText(106, "https://example.org/m/0123456789abcdef");
    expect(t).toContain("Meeting #106");
    expect(t).toContain("https://example.org/m/0123456789abcdef");
    expect(t).toMatch(/vote/i);
    expect(t).not.toContain("\u2014");
  });
});

describe("rateUrlFor (the thank-you's rating link)", () => {
  const codes = [
    { meetingId: "m1", number: 106, startsAt: "2026-12-13T10:15:00.000Z", code: "0123456789abcdef" },
    { meetingId: "m2", number: 105, startsAt: "2026-12-06T10:15:00.000Z", code: "fedcba9876543210" },
  ];
  it("is the room of the meeting on the day the guest came, while its link still works (7 days)", () => {
    expect(rateUrlFor(codes, "2026-12-13", new Date("2026-12-15T05:00:00Z"), "https://club.example.com")).toBe("https://club.example.com/m/0123456789abcdef?tab=rate");
    expect(rateUrlFor(codes, "2026-12-13", new Date("2026-12-20T18:00:00Z"), "https://club.example.com")).toBe("https://club.example.com/m/0123456789abcdef?tab=rate");
    expect(rateUrlFor(codes, "2026-12-13", new Date("2026-12-20T19:00:00Z"), "https://club.example.com")).toBeNull(); // 21 Dec in India
    expect(rateUrlFor(codes, "2026-12-20", new Date("2026-12-20T05:00:00Z"), "https://club.example.com")).toBeNull();
    expect(rateUrlFor(codes, null, new Date("2026-12-15T05:00:00Z"), "https://club.example.com")).toBeNull();
  });
});
