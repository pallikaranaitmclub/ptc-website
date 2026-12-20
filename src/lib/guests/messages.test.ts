/**
 * The words of the guest emails and of the admin's WhatsApp buttons (spec
 * "Guest invites and follow-up", picks 3 and 5). Invented names and
 * example.com addresses; the club details are the test's own.
 */
import { describe, expect, it } from "vitest";
import { guestEmail, guestStopUrl, guestWhatsappText, guestWhatsappUrl, waDigits, type GuestContext } from "./messages";

const ctx: GuestContext = {
  siteUrl: "https://club.example.com",
  club: {
    name: "Test Speakers Club",
    startTime: "4:00 PM",
    endTime: "6:00 PM",
    arriveBy: "3:45 PM",
    venueName: "Little Test Hall",
    address: "1 Test Street, Pallikaranai, Chennai 600100",
    mapUrl: "https://www.google.com/maps/dir/?api=1&destination=1%20Test%20Street",
    contactName: "Test Vpm",
    whatsappDigits: "919000000099",
  },
};
const priya = { fullName: "Priya Testguest", visitDate: "2027-01-03", token: "a".repeat(64) };

describe("guestEmail", () => {
  it("welcome: date, time, venue, map link, what to expect, and her own stop link", () => {
    const e = guestEmail("welcome", { ...ctx, now: new Date("2026-12-29T13:00:00Z") }, priya);
    expect(e.subject).toBe("See you on Sunday, 3 January 2027");
    expect(e.text).toContain("Hello Priya,");
    expect(e.text).toContain("When: Sunday, 3 January 2027, 4:00 PM to 6:00 PM (India time). Please arrive by 3:45 PM.");
    expect(e.text).toContain("Where: Little Test Hall, 1 Test Street, Pallikaranai, Chennai 600100");
    expect(e.text).toContain(`Map: ${ctx.club.mapUrl}`);
    expect(e.text).toContain("Your first two visits are free.");
    expect(e.text).toContain(`Stop these emails: https://club.example.com/emails/guest-stop/${"a".repeat(64)}`);
  });

  it("welcome the day before says tomorrow", () => {
    expect(guestEmail("welcome", { ...ctx, now: new Date("2027-01-02T13:00:00Z") }, priya).subject).toBe("See you tomorrow at Test Speakers Club");
  });

  it("reminder: tomorrow, with the map link", () => {
    const e = guestEmail("reminder", { ...ctx, now: new Date("2027-01-02T13:00:00Z") }, priya);
    expect(e.subject).toBe("See you tomorrow at Test Speakers Club");
    expect(e.text).toContain(`Map: ${ctx.club.mapUrl}`);
  });

  it("thank-you: with a Join the club link (a WhatsApp message to the club)", () => {
    const e = guestEmail("thank_you", { ...ctx, now: new Date("2027-01-04T13:00:00Z") }, priya);
    expect(e.subject).toBe("Thank you for coming to Test Speakers Club");
    expect(e.text).toMatch(/Join the club: https:\/\/wa\.me\/919000000099\?text=/);
    expect(e.text).not.toContain("Tell us how it went");
  });

  it("thank-you: asks how it went with the meeting's rating link when there is one", () => {
    const rateUrl = "https://club.example.com/m/0123456789abcdef?tab=rate";
    const e = guestEmail("thank_you", { ...ctx, now: new Date("2027-01-04T13:00:00Z") }, { ...priya, rateUrl });
    expect(e.text).toContain(`Tell us how it went: ${rateUrl}`);
    expect(guestEmail("welcome", ctx, { ...priya, rateUrl }).text).not.toContain("Tell us how it went");
  });

  it("come again: Thursday to Saturday after the visit, it invites to this Sunday and names its date", () => {
    for (const day of ["2027-01-07", "2027-01-08", "2027-01-09"]) {
      const e = guestEmail("come_again", { ...ctx, now: new Date(`${day}T13:00:00Z`) }, priya);
      expect(e.subject).toBe("Come again this Sunday, 10 January 2027");
      expect(e.text).toContain("Come again this Sunday, 10 January 2027: your second visit is free too.");
      expect(e.text).toContain("When: Sunday, 10 January 2027, 4:00 PM to 6:00 PM");
    }
  });

  it("come again on WhatsApp: the same Sunday; a preview names the Sunday a week after the visit", () => {
    expect(guestWhatsappText("come_again", { ...ctx, now: new Date("2027-01-07T13:00:00Z") }, priya)).toContain("Come again this Sunday, 10 January 2027,");
    expect(guestWhatsappText("come_again", ctx, priya)).toContain("Come again this Sunday, 10 January 2027,");
  });

  it("a preview has no stop link; the greeting uses the first name and a line break in a name never starts a line", () => {
    const e = guestEmail("welcome", ctx, { ...priya, fullName: "Priya\nBcc: x@example.com", token: null });
    expect(e.text).not.toContain("/emails/guest-stop/");
    expect(e.text).toContain("Hello Priya,");
    expect(e.text).not.toMatch(/^Bcc:/m);
  });
});

describe("guestStopUrl", () => {
  it("is under /emails, which the visitor stats never count", () => {
    expect(guestStopUrl("https://club.example.com", "b".repeat(64))).toBe(`https://club.example.com/emails/guest-stop/${"b".repeat(64)}`);
  });
});

describe("WhatsApp buttons", () => {
  it("adds 91 to a 10-digit Indian number and keeps a number that has it", () => {
    expect(waDigits("+91 90000 00101")).toBe("919000000101");
    expect(waDigits("90000 00101")).toBe("919000000101");
    expect(waDigits("09000000101")).toBe("919000000101");
    expect(waDigits("+44 20 7946 0000")).toBe("442079460000");
    expect(waDigits("12")).toBeNull();
  });

  it("each text is ready for the guest, also when they gave no email", () => {
    for (const m of ["welcome", "reminder", "thank_you", "come_again"] as const) {
      const text = guestWhatsappText(m, { ...ctx, now: new Date("2027-01-04T13:00:00Z") }, priya);
      expect(text).toMatch(/^Hi Priya,/);
      expect(text).toContain("Test Speakers Club");
    }
    expect(guestWhatsappText("reminder", ctx, priya)).toContain(ctx.club.mapUrl);
    const url = guestWhatsappUrl("+91 90000 00101", "Hi Priya, see you & bye");
    expect(url).toBe("https://wa.me/919000000101?text=Hi%20Priya%2C%20see%20you%20%26%20bye");
    expect(guestWhatsappUrl("abc", "x")).toBeNull();
  });
});

describe("the thank-you asks how it went (meeting feedback and voting)", () => {
  it("the WhatsApp thank-you ends with the meeting's rating link when there is one", () => {
    const rateUrl = "https://club.example.com/m/0123456789abcdef?tab=rate";
    const text = guestWhatsappText("thank_you", ctx, { ...priya, rateUrl });
    expect(text.split("\n").at(-1)).toBe(`Tell us how it went: ${rateUrl}`);
    expect(guestWhatsappText("thank_you", ctx, priya)).not.toContain("Tell us how it went");
    expect(guestWhatsappText("welcome", ctx, { ...priya, rateUrl })).not.toContain("Tell us how it went");
  });
});
