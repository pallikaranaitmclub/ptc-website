/**
 * The admin "This week" panel (spec scenario 6): the next website meeting,
 * all four messages as WhatsApp texts and email previews, who each would go
 * to, and the newest run, read through the admin's own data (RLS), whether
 * the master switch is on or off. Invented names and example.com addresses.
 */
import { describe, expect, it } from "vitest";
import { FakeStore, type FakeMeetingRow, type FakePersonRow } from "@/lib/forms/backend/fake";
import { FakeAdminData } from "@/lib/admin/fake-data";
import { FAKE_ADMIN } from "@/lib/admin/fake-users";
import { loadWeeklyPanel } from "./admin-panel";

const NOW = new Date("2026-12-28T05:30:00Z"); // Monday, 6 days before
const M106 = "00000000-0000-4000-8000-000000000106";
const person = (id: string, full_name: string, email: string | null, over: Partial<FakePersonRow> = {}): FakePersonRow => ({
  id,
  full_name,
  bio: null,
  photo_path: null,
  phone: null,
  email,
  consent_profile: false,
  consent_photo: false,
  consent_phone: false,
  consent_email: false,
  kind: "member",
  ...over,
});
const meeting = (id: string, number: number, starts_at: string, over: Partial<FakeMeetingRow> = {}): FakeMeetingRow => ({
  id,
  number,
  title: `Meeting #${number}`,
  theme: null,
  starts_at,
  ends_at: null,
  status: "published",
  kind: "regular",
  venue_override: null,
  agenda: [],
  role_booking: "site",
  ...over,
});
const P = { asha: "00000000-0000-4000-8000-0000000000a1", ravi: "00000000-0000-4000-8000-0000000000a2", mala: "00000000-0000-4000-8000-0000000000a3" };

function setup(over: { meetings?: FakeMeetingRow[] } = {}) {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }],
    meetings: over.meetings ?? [
      meeting("00000000-0000-4000-8000-000000000105", 105, "2026-12-31T10:30:00.000Z", { role_booking: "t360" }),
      meeting(M106, 106, "2027-01-03T10:30:00.000Z"),
    ],
    meeting_role_slots: [
      { id: "00000000-0000-4000-8000-0000000001a1", meeting_id: M106, role_name: "Timer", person_id: P.asha, guest_name: null },
      { id: "00000000-0000-4000-8000-0000000001a2", meeting_id: M106, role_name: "Toastmaster of the Day", person_id: null, guest_name: null },
      { id: "00000000-0000-4000-8000-0000000001a3", meeting_id: M106, role_name: "Prepared Speaker 1", person_id: P.ravi, guest_name: null },
    ],
    people: [
      person(P.asha, "Asha Testmember", "asha.test@example.com"),
      person(P.ravi, "Ravi Testmember", "ravi.test@example.com"),
      person(P.mala, "Mala Testmember", "mala.test@example.com", { weekly_emails: false }),
    ],
    weekly_email_runs: [{ id: 1, ran_at: "2026-12-27T13:00:00.000Z", outcome: "off", meeting_number: null, message: null, sent: 0, failed: 0, error_codes: [] }],
  });
  return new FakeAdminData(store, FAKE_ADMIN.id, () => NOW);
}

const OPTS = { now: NOW, venue: "Little Test Hall, Pallikaranai", siteUrl: "https://club.example.com" };

describe("loadWeeklyPanel", () => {
  it("shows all four messages for the next website meeting, with recipients and the last run, while the switch is off", async () => {
    const panel = await loadWeeklyPanel(setup(), OPTS);
    expect(panel.enabled).toBe(false);
    expect(panel.meeting?.number).toBe(106);
    expect(panel.today).toBe("roles_open");
    expect(panel.lastRun).toMatchObject({ outcome: "off" });
    expect(panel.messages.map((m) => [m.message, m.label, m.recipients, m.sendsOn])).toEqual([
      ["roles_open", "Roles open", 2, "28 Dec 2026"],
      ["still_open", "Still open", 0, "30 Dec 2026"], // both members with emails hold a role
      ["details", "Add your speech details", 1, "1 Jan 2027"], // Ravi's speech has no title
      ["final_agenda", "Final agenda", 2, "2 Jan 2027"],
    ]);
    for (const m of panel.messages) {
      expect(m.whatsapp).toContain("Meeting #106");
      expect(m.email.subject.length).toBeGreaterThan(0);
      // a preview never carries anyone's stop link
      expect(m.email.text).not.toMatch(/\/emails\/stop\/[0-9a-f]{64}/);
    }
    expect(panel.messages[0].whatsapp).toContain("Toastmaster of the Day");
  });

  it("finds the next website meeting even beyond 7 days, and none when there is none", async () => {
    const later = await loadWeeklyPanel(setup({ meetings: [meeting(M106, 106, "2027-01-10T10:30:00.000Z")] }), OPTS);
    expect(later.meeting?.number).toBe(106);
    expect(later.today).toBeNull();
    const none = await loadWeeklyPanel(setup({ meetings: [meeting(M106, 106, "2027-01-03T10:30:00.000Z", { role_booking: "t360" })] }), OPTS);
    expect(none.meeting).toBeNull();
    expect(none.messages).toEqual([]);
  });

  it("previews the email for one person: their own role line, no stop link", async () => {
    const panel = await loadWeeklyPanel(setup(), OPTS);
    const preview = panel.previewFor("final_agenda", { id: P.asha, fullName: "Asha Testmember" });
    expect(preview.text).toContain("Your role: Timer");
    expect(preview.text).not.toMatch(/\/emails\/stop\/[0-9a-f]{64}/);
  });
});
