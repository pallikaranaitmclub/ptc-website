/**
 * The four weekly emails and their WhatsApp texts (spec "Weekly announcement
 * cycle"). Meeting #106 on Sunday 3 January 2027 at 4:00 PM India time.
 * Invented names, example.com addresses and a made-up venue only.
 */
import { describe, expect, it } from "vitest";
import { EMPTY_DETAILS } from "@/lib/roles/site-booking";
import { personalLines, stopUrl, weeklyEmail, whatsappText, type WeeklyContext } from "./messages";
import type { WeeklySlot } from "./planner";

const SITE = "https://club.example.com";
const TOKEN = "0123456789abcdef".repeat(4);

const slot = (id: string, roleName: string, personId: string | null = null, holderName: string | null = null, over: Partial<WeeklySlot> = {}): WeeklySlot => ({
  id: `00000000-0000-4000-8000-0000000000${id}`,
  meetingId: "m106",
  roleName,
  personId,
  holderName,
  guest: false,
  details: EMPTY_DETAILS,
  ...over,
});

const CTX: WeeklyContext = {
  meeting: {
    id: "m106",
    number: 106,
    title: "Meeting #106",
    theme: "Courage",
    startsAt: "2027-01-03T10:30:00.000Z",
    endsAt: "2027-01-03T12:30:00.000Z",
    status: "published",
    roleBooking: "site",
    venueOverride: null,
    agendaPlan: null,
  },
  slots: [
    slot("01", "Toastmaster of the Day"),
    slot("02", "General Evaluator"),
    slot("03", "Timer", "asha", "Asha Testmember"),
    slot("04", "Prepared Speaker 1", "ravi", "Ravi Testmember"),
    slot("05", "Evaluator 1"),
    slot("06", "Grammarian", null, "Guest", { guest: true, details: { ...EMPTY_DETAILS, word: "Brave" } }),
    slot("07", "Listener", "meena", "Meena Testmember"),
    slot("08", "Quiz Master"),
  ],
  venue: "Little Test Hall, 1 Test Street, Pallikaranai",
  siteUrl: SITE,
};

const RAVI = { id: "ravi", fullName: "Ravi Testmember", token: TOKEN };
const ASHA = { id: "asha", fullName: "Asha Testmember", token: TOKEN };
const NOROLE = { id: "kavi", fullName: "Kavi Testmember", token: TOKEN };

describe("every email", () => {
  it("ends with a one-click stop link with the member's own token", () => {
    expect(stopUrl(SITE, TOKEN)).toBe(`${SITE}/emails/stop/${TOKEN}`);
    for (const m of ["roles_open", "still_open", "details", "final_agenda"] as const) {
      const email = weeklyEmail(m, CTX, RAVI);
      expect(email.text).toContain(`Stop these emails: ${SITE}/emails/stop/${TOKEN}`);
      expect(email.text).toContain("Hello Ravi Testmember,");
      expect(email.subject).toContain("Meeting #106");
    }
  });

  it("keeps a name on one line and never in the subject", () => {
    const email = weeklyEmail("roles_open", CTX, { ...RAVI, fullName: "Ravi\nBcc: x@example.com" });
    expect(email.text).toContain("Hello Ravi Bcc: x@example.com,");
    expect(email.subject).not.toMatch(/[\r\n]/);
    expect(email.subject).not.toContain("Ravi");
  });

  it("a preview with no token says where the link goes", () => {
    expect(weeklyEmail("roles_open", CTX, { ...RAVI, token: null }).text).toContain("Stop these emails: (each member's own link)");
  });
});

describe("Roles open", () => {
  const email = weeklyEmail("roles_open", CTX, RAVI);

  it("has the date, time, venue, theme and the book link", () => {
    expect(email.subject).toBe("Roles open for Meeting #106");
    expect(email.text).toContain("When: Sunday, 3 January 2027, 4:00 PM (India time)");
    expect(email.text).toContain("Where: Little Test Hall, 1 Test Street, Pallikaranai");
    expect(email.text).toContain("Theme: Courage");
    expect(email.text).toContain(`Book a role: ${SITE}/meetings/106`);
  });

  it("lists the open main roles by group, not booked roles or open extras, and no names", () => {
    expect(email.text).toContain("Key roles\n- Toastmaster of the Day\n- General Evaluator");
    expect(email.text).toContain("Evaluators\n- Evaluator 1");
    expect(email.text).not.toContain("- Timer");
    expect(email.text).not.toContain("Quiz Master");
    expect(email.text).not.toContain("Asha");
  });

  it("uses the meeting's own venue when it has one", () => {
    const text = weeklyEmail("roles_open", { ...CTX, meeting: { ...CTX.meeting, venueOverride: "Test Annex" } }, RAVI).text;
    expect(text).toContain("Where: Test Annex");
  });
});

describe("Still open", () => {
  it("lists only the open main roles and the book link", () => {
    const email = weeklyEmail("still_open", CTX, NOROLE);
    expect(email.subject).toBe("Still open for Meeting #106");
    expect(email.text).toContain("- Toastmaster of the Day");
    expect(email.text).toContain("- Evaluator 1");
    expect(email.text).not.toContain("Quiz Master");
    expect(email.text).toContain(`Book a role: ${SITE}/meetings/106`);
  });
});

describe("Add your speech details", () => {
  it("names the member's role and what is missing, with the meeting page link", () => {
    const email = weeklyEmail("details", CTX, RAVI);
    expect(email.subject).toBe("Add your speech details for Meeting #106");
    expect(email.text).toContain("Prepared Speaker 1: please add your speech title");
    expect(email.text).toContain(`${SITE}/meetings/106`);
    expect(email.text).not.toContain("Timer");
  });
});

describe("the final agenda", () => {
  it("has the agenda with members' full names and Guest for a guest, never the guest's typed name", () => {
    const email = weeklyEmail("final_agenda", CTX, NOROLE);
    expect(email.subject).toBe("Agenda for Meeting #106");
    expect(email.text).toContain("Agenda for Meeting #106");
    expect(email.text).toContain("Timer: Asha Testmember");
    expect(email.text).toContain("Grammarian: Guest");
    expect(email.text).toContain("Word of the day: Brave");
    expect(email.text).toContain(`See the agenda: ${SITE}/meetings/106/agenda`);
    expect(email.text).not.toContain("*");
    expect(email.text).not.toContain("Your role");
  });

  it("says tomorrow or today by the India date it is sent on", () => {
    const sat = { ...CTX, now: new Date("2027-01-02T13:00:00Z") }; // Saturday 6:30 PM, the day before
    const sun = { ...CTX, now: new Date("2027-01-03T03:00:00Z") }; // Sunday 8:30 AM, a catch-up on the day
    expect(weeklyEmail("final_agenda", sat, NOROLE).text).toContain("See you tomorrow at Meeting #106.");
    expect(weeklyEmail("final_agenda", sun, NOROLE).text).toContain("See you today at Meeting #106.");
    expect(weeklyEmail("final_agenda", sun, NOROLE).text).not.toContain("tomorrow");
    expect(weeklyEmail("final_agenda", CTX, NOROLE).text).toContain("See you tomorrow at Meeting #106."); // previews read as the day before
  });

  it("gives each role holder their own line with the time", () => {
    expect(personalLines(CTX, "asha")).toEqual(["Your role: Timer, 4:35 PM to 4:40 PM"]);
    expect(personalLines(CTX, "ravi")).toEqual(["Your role: Prepared Speaker 1, 4:40 PM to 5:10 PM"]);
    expect(personalLines(CTX, "meena")).toEqual(["Your role: Listener"]);
    expect(personalLines(CTX, "kavi")).toEqual([]);
    const text = weeklyEmail("final_agenda", CTX, ASHA).text;
    expect(text.indexOf("Your role: Timer, 4:35 PM to 4:40 PM")).toBeLessThan(text.indexOf("Agenda for Meeting #106"));
  });
});

describe("WhatsApp texts for the admin panel", () => {
  it("Roles open and Still open list open roles and the book link, never a name", () => {
    for (const m of ["roles_open", "still_open"] as const) {
      const text = whatsappText(m, CTX);
      expect(text).toContain("Meeting #106");
      expect(text).toContain("Toastmaster of the Day");
      expect(text).toContain(`${SITE}/meetings/106`);
      expect(text).not.toContain("Asha");
    }
  });

  it("Still open says so when every main role is booked", () => {
    const booked = { ...CTX, slots: CTX.slots.filter((s) => s.personId !== null || s.guest) };
    expect(whatsappText("still_open", booked)).toContain("All main roles are booked for Meeting #106");
  });

  it("details lists the roles still missing details", () => {
    const text = whatsappText("details", CTX);
    expect(text).toContain("Prepared Speaker 1 (speech title)");
    expect(text).not.toContain("Grammarian (");
    expect(text).toContain(`${SITE}/meetings/106`);
  });

  it("the final agenda is the agenda in WhatsApp bold with full names", () => {
    const text = whatsappText("final_agenda", CTX);
    expect(text).toContain("*Agenda for Meeting #106*");
    expect(text).toContain("Timer: Asha Testmember");
  });
});
