import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import type { AdminContext } from "@/lib/admin/auth";
import { FakeAdminData } from "@/lib/admin/fake-data";
import { FAKE_ADMIN, FAKE_MEMBER } from "@/lib/admin/fake-users";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { FakeStore } from "@/lib/forms/backend/fake";
import type { MailMessage } from "@/lib/forms/mail";

/**
 * The weekly emails on the admin screens: the master switch (off by default,
 * audited, never public) and "Send test to me", which sends only to the
 * signed-in admin's own email, through the fake transport here.
 * Invented names and example.com addresses.
 */

const ctx = vi.hoisted(() => ({ current: { state: "signed_out" } as AdminContext }));
vi.mock("@/lib/admin/auth", () => ({ getAdminContextForAction: async () => ctx.current }));
const mail = vi.hoisted(() => ({ sent: [] as MailMessage[], fail: false }));
vi.mock("@/lib/weekly/runtime", () => ({
  weeklyMail: () => ({
    send: async (m: MailMessage) => {
      if (mail.fail) throw new Error("Resend answered 500");
      mail.sent.push(m);
    },
  }),
  weeklyVenue: async () => "Little Test Hall, Pallikaranai",
}));
vi.mock("@/lib/test-clock", () => ({ serverNow: () => new Date("2026-12-28T05:30:00Z") }));

import { saveWeeklySwitch, sendWeeklyTest } from "./weekly";

const M = "00000000-0000-4000-8000-000000000106";
const NOW = new Date("2026-12-28T05:30:00Z");

function setup(user: { id: string; email: string | null } = { id: FAKE_ADMIN.id, email: "admin.test@example.com" }) {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }],
    meetings: [{ id: M, number: 106, title: "Meeting #106", theme: null, starts_at: "2027-01-03T10:30:00.000Z", ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: [], role_booking: "site" }],
    meeting_role_slots: [{ id: "00000000-0000-4000-8000-0000000001a1", meeting_id: M, role_name: "Timer", person_id: null, guest_name: null }],
    people: [
      { id: "00000000-0000-4000-8000-0000000000a1", full_name: "Asha Testmember", bio: null, photo_path: null, phone: null, email: "asha.test@example.com", consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, kind: "member" },
    ],
  });
  ctx.current = { state: "admin", user, data: new FakeAdminData(store, user.id, () => NOW) };
  return store;
}

const form = (values: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
};

describe("saveWeeklySwitch", () => {
  it("turns the weekly emails on and off as a private, audited setting", async () => {
    const store = setup();
    expect(await saveWeeklySwitch(IDLE, form({ weekly_emails_on: "on" }))).toMatchObject({ status: "ok" });
    expect(store.state.site_settings.find((r) => r.key === "weekly.emails_on")).toEqual({ key: "weekly.emails_on", value: true, is_public: false });
    expect(store.state.audit_log.at(-1)).toMatchObject({ table_name: "site_settings", row_id: "weekly.emails_on" });
    expect(await saveWeeklySwitch(IDLE, form({}))).toMatchObject({ status: "ok" });
    expect(store.state.site_settings.find((r) => r.key === "weekly.emails_on")?.value).toBe(false);
  });

  it("refuses without an admin session, touching nothing", async () => {
    const store = setup();
    ctx.current = { state: "signed_out" };
    expect(await saveWeeklySwitch(IDLE, form({ weekly_emails_on: "on" }))).toEqual({ status: "error", message: ADMIN_MESSAGES.signedOut, fieldErrors: {} });
    ctx.current = { state: "admin", user: { id: FAKE_MEMBER.id, email: null }, data: new FakeAdminData(store, FAKE_MEMBER.id, () => NOW) };
    expect(await saveWeeklySwitch(IDLE, form({ weekly_emails_on: "on" }))).toMatchObject({ status: "error" });
    expect(store.state.site_settings.some((r) => r.key === "weekly.emails_on")).toBe(false);
  });
});

describe("sendWeeklyTest", () => {
  beforeEach(() => {
    mail.sent = [];
    mail.fail = false;
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://club.example.com");
    vi.stubEnv("WEEKLY_FROM_EMAIL", "Club Test <weekly@example.com>");
  });

  it("sends the chosen message to the signed-in admin's own email only, marked as a test", async () => {
    setup();
    const result = await sendWeeklyTest(IDLE, form({ message: "roles_open", to: "someone.else@example.com" }));
    expect(result).toMatchObject({ status: "ok", message: "Test sent to admin.test@example.com." });
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toMatchObject({ to: "admin.test@example.com", from: "Club Test <weekly@example.com>", subject: "[Test] Roles open for Meeting #106" });
    expect(mail.sent[0].text).not.toMatch(/\/emails\/stop\/[0-9a-f]{64}/);
  });

  it("refuses an unknown message, an admin with no email, missing settings, and no admin session", async () => {
    setup();
    expect(await sendWeeklyTest(IDLE, form({ message: "everything" }))).toMatchObject({ status: "error" });
    setup({ id: FAKE_ADMIN.id, email: null });
    expect(await sendWeeklyTest(IDLE, form({ message: "roles_open" }))).toMatchObject({ status: "error" });
    setup();
    vi.stubEnv("WEEKLY_FROM_EMAIL", "");
    expect(await sendWeeklyTest(IDLE, form({ message: "roles_open" }))).toMatchObject({ status: "error" });
    ctx.current = { state: "signed_out" };
    expect(await sendWeeklyTest(IDLE, form({ message: "roles_open" }))).toMatchObject({ status: "error", message: ADMIN_MESSAGES.signedOut });
    expect(mail.sent).toEqual([]);
  });

  it("allows 5 test sends per admin in 10 minutes, then says to wait", async () => {
    setup();
    for (let i = 0; i < 5; i++) expect(await sendWeeklyTest(IDLE, form({ message: "roles_open" }))).toMatchObject({ status: "ok" });
    expect(await sendWeeklyTest(IDLE, form({ message: "roles_open" }))).toMatchObject({
      status: "error",
      message: "You have sent 5 test emails in the last 10 minutes. Please wait a few minutes and try again.",
    });
    expect(mail.sent).toHaveLength(5);
  });

  it("says plainly when the send fails", async () => {
    setup();
    mail.fail = true;
    expect(await sendWeeklyTest(IDLE, form({ message: "final_agenda" }))).toMatchObject({ status: "error", message: "The test email could not be sent. Please try again later." });
  });
});
