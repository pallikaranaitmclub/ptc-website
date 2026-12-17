/**
 * Invite links (spec "Guest invites and follow-up", pick 1, scenarios 1 and
 * 7): /visit?m=<meeting>&by=<code>, what the form does with them, the
 * member's WhatsApp text and the QR code. Invented codes only.
 */
import { describe, expect, it } from "vitest";
import { inviteParams, inviteUrl, inviteVisitDate, inviteWhatsappText } from "./invite";
import { qrSvg } from "./qr";

const CODE = "0123456789abcdef";
const NOW = new Date("2026-12-29T06:00:00Z");
const MEETINGS = [
  { number: 105, startsAt: "2026-12-27T10:30:00.000Z" },
  { number: 106, startsAt: "2027-01-03T10:30:00.000Z" },
  { number: 107, startsAt: "2027-01-06T10:30:00.000Z" }, // a Wednesday special meeting
];
const SUNDAYS = ["2027-01-03", "2027-01-10"];

describe("inviteVisitDate", () => {
  it("m picks the date of a published upcoming meeting that the form offers", () => {
    expect(inviteVisitDate("106", MEETINGS, SUNDAYS, NOW)).toBe("2027-01-03");
  });
  it("ignores a past meeting, an unknown number, a date the form does not offer, and junk", () => {
    expect(inviteVisitDate("105", MEETINGS, SUNDAYS, NOW)).toBeNull();
    expect(inviteVisitDate("999", MEETINGS, SUNDAYS, NOW)).toBeNull();
    expect(inviteVisitDate("107", MEETINGS, SUNDAYS, NOW)).toBeNull();
    for (const m of [null, "", "106abc", "-1", "1e2"]) expect(inviteVisitDate(m, MEETINGS, SUNDAYS, NOW)).toBeNull();
  });
});

describe("inviteParams", () => {
  it("reads m and a well-formed by; a forged-looking by is dropped", () => {
    expect(inviteParams(`?m=106&by=${CODE}`)).toEqual({ m: "106", by: CODE });
    expect(inviteParams("?m=106&by=<b>")).toEqual({ m: "106", by: null });
    expect(inviteParams("")).toEqual({ m: null, by: null });
  });
});

describe("inviteUrl and the WhatsApp text", () => {
  it("builds the member's link for the meeting, or a general one", () => {
    expect(inviteUrl("https://club.example.com", CODE, 106)).toBe(`https://club.example.com/visit?m=106&by=${CODE}`);
    expect(inviteUrl("https://club.example.com", CODE, null)).toBe(`https://club.example.com/visit?by=${CODE}`);
    expect(inviteUrl("https://club.example.com", null, null)).toBe("https://club.example.com/visit");
  });
  it("the invite text names the meeting, the time and the link", () => {
    const text = inviteWhatsappText({
      clubName: "Test Speakers Club",
      meeting: { number: 106, startsAt: "2027-01-03T10:30:00.000Z" },
      url: `https://club.example.com/visit?m=106&by=${CODE}`,
      startTime: "4:00 PM",
      endTime: "6:00 PM",
      venueName: "Little Test Hall",
    });
    expect(text).toContain("Test Speakers Club");
    expect(text).toContain("Sunday, 3 January 2027, 4:00 PM to 6:00 PM");
    expect(text).toContain("Little Test Hall");
    expect(text).toContain(`https://club.example.com/visit?m=106&by=${CODE}`);
  });
});

describe("qrSvg", () => {
  it("makes an SVG on the server, with a title for screen readers", async () => {
    const svg = await qrSvg(`https://club.example.com/visit?m=106&by=${CODE}`, "QR code for the invite link");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("<title>QR code for the invite link</title>");
    expect(svg).toContain('role="img"');
    expect(svg).not.toContain("<script");
  });
  it("escapes the title", async () => {
    expect(await qrSvg("https://club.example.com/visit", "a <b> & c")).toContain("<title>a &lt;b&gt; &amp; c</title>");
  });
});
