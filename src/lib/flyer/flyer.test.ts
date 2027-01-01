import { describe, expect, it } from "vitest";
import { buildFlyer, flyerCaption, flyerEmail, flyerHeadline, headlineSize, type FlyerInput, type FlyerRole } from "./flyer";
import { flyerPng } from "./image";

const role = (roleName: string, name: string | null, booked = true): FlyerRole => ({ roleName, booked, name });
const INPUT: FlyerInput = {
  number: 107,
  startsAt: "2027-01-03T10:15:00Z",
  endsAt: "2027-01-03T12:30:00Z",
  theme: "Small Steps",
  chiefGuests: [{ name: "Gita Test", role: "Chief Guest" }],
  roles: [
    role("Toastmaster of the Day", "Asha Test"),
    role("General Evaluator", null),
    role("Table Topics Master", null, false),
    role("Keynote Speaker", "Guest"),
    role("Ice Breaker Speech 1", "Farid Test"),
    role("Prepared Speaker 2", null),
    role("Prepared Speaker 1", "Dev Test"),
    role("Timer", "Tara Test"),
  ],
  venueName: "Test School",
  address: "1 Test Street",
  contact: { name: "TM Contact Test", phone: "+91 90000 00000" },
  clubName: "Test Club",
  siteUrl: "https://club.example.com",
};

describe("buildFlyer", () => {
  it("shows the day in India time, the chief guest, the main roles and the speakers", () => {
    const f = buildFlyer(INPUT);
    expect([f.date, f.time, f.visitUrl]).toEqual(["Sunday, 3 January 2027", "3:45 PM to 6:00 PM", "https://club.example.com/visit?m=107"]);
    expect(f.people).toEqual([
      { role: "Chief Guest", name: "Gita Test" },
      { role: "Toastmaster of the Day", name: "Asha Test" },
      { role: "Speakers", name: "Dev Test, Farid Test" },
    ]);
  });
  it("leaves out a hidden name and a guest, and tells the admin what is missing", () => {
    expect(buildFlyer(INPUT).gaps).toEqual([
      "General Evaluator is booked, but that person's name is not allowed on the website, so it is left out.",
      "Table Topics Master is not booked yet.",
    ]);
  });
  it("without a theme has a general line for the meeting's own day", () => {
    const f = buildFlyer({ ...INPUT, theme: " ", roles: [], chiefGuests: [] });
    expect(flyerHeadline(f)).toBe("Find your voice this Sunday");
    expect(f.gaps[0]).toContain("theme");
    expect(f.people).toEqual([]);
    expect(flyerCaption(f)).toContain("✨ *Meeting #107*");
  });
});

describe("the words", () => {
  it("the caption has the facts, the free visit line and no em dash", () => {
    const text = flyerCaption(buildFlyer(INPUT));
    for (const part of ['*Meeting #107: "Small Steps"*', "Sunday, 3 January 2027", "Test School", "Guest visits are free.", "https://club.example.com/visit?m=107", "TM Contact Test: +91 90000 00000"]) expect(text).toContain(part);
    expect(text).not.toMatch(/[—–]|first visit/i);
  });
  it("the email links the page, lists the gaps and carries the caption", () => {
    const f = buildFlyer(INPUT);
    const mail = flyerEmail(f, "https://club.example.com/admin/meetings/x/flyer");
    expect(mail.subject).toBe("Flyer ready: Meeting #107, Sunday, 3 January 2027");
    expect(mail.text).toContain("/admin/meetings/x/flyer");
    expect(mail.text).toContain("- Table Topics Master is not booked yet.");
    expect(mail.text).toContain(flyerCaption(f));
  });
});

describe("the picture", () => {
  it("makes a long headline smaller, and smaller still with less room", () => {
    expect(headlineSize("Small Steps", 480)).toBe(116);
    const long = "A long theme typed with great love for detail that goes on and on";
    expect(headlineSize(long, 480)).toBeLessThan(116);
    expect(headlineSize(long, 180)).toBeLessThan(headlineSize(long, 480));
  });
  it("is a 1080 by 1350 PNG", async () => {
    const png = await flyerPng(buildFlyer(INPUT));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1350]);
  });
});
