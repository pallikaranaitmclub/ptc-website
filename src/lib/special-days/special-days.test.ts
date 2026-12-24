import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { FakeAdminData } from "@/lib/admin/fake-data";
import { FAKE_ADMIN, FAKE_MEMBER } from "@/lib/admin/fake-users";
import { FakeStore, type FakePersonRow } from "@/lib/forms/backend/fake";
import { FakeMemberData } from "@/lib/members/fake-data";
import type { MailMessage } from "@/lib/forms/mail";
import { ALERT_EMAIL_KEY, DATE_PROBLEMS, fallsOn, indiaDate, parseSpecialDays } from "./dates";
import { FakeSpecialDaysStore } from "./fake-store";
import { runSpecialDaysJob, type SpecialDaysStore } from "./job";
import { alertEmail, wishLink, wishText } from "./messages";
import { SupabaseSpecialDaysStore } from "./supabase-store";

/** Spec "Birthday and wedding anniversary alerts". Invented people and example.com addresses. */

const NOW = new Date("2027-03-14T01:30:00Z"); // 7 AM in India
const LOGIN = "c0000000-0000-4000-8000-0000000000a1";
const person = (n: number, full_name: string, more: Partial<FakePersonRow> = {}): FakePersonRow => ({
  id: `c1000000-0000-4000-8000-00000000000${n}`, full_name, bio: null, photo_path: null, phone: null, email: null,
  consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, kind: "member", ...more,
});
const form = (v: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, x] of Object.entries(v)) fd.set(k, x);
  return fd;
};
function setup() {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }],
    people: [person(1, "Asha Testmember", { phone: "+91 90000 00001", auth_user_id: LOGIN }), person(2, "Ravi Testmember"), person(3, "Old Alumni", { kind: "alumni" })],
    site_settings: [{ key: ALERT_EMAIL_KEY, value: "vpe@example.com", is_public: false }],
  });
  const admin = new FakeAdminData(store, FAKE_ADMIN.id, () => NOW);
  const sent: MailMessage[] = [];
  let fail = false;
  const run = (now = NOW) =>
    runSpecialDaysJob({
      store: new FakeSpecialDaysStore(store, () => now),
      mail: { send: async (m) => { if (fail) throw new Error("Resend answered 500"); sent.push(m); } },
      from: "club@example.com", siteUrl: "https://club.example.com", log: () => {},
    });
  return { store, admin, sent, run, setFail: (v: boolean) => (fail = v) };
}

describe("dates", () => {
  it("reads both, one or none, and refuses half a date and dates that do not exist", () => {
    expect(parseSpecialDays(form({ birthday_day: "14", birthday_month: "3", anniversary_day: "", anniversary_month: "" }))).toEqual({ ok: true, value: { birthday: { month: 3, day: 14 }, anniversary: null } });
    expect(parseSpecialDays(form({}))).toEqual({ ok: true, value: { birthday: null, anniversary: null } });
    expect(parseSpecialDays(form({ birthday_day: "14", anniversary_day: "31", anniversary_month: "4" }))).toEqual({ ok: false, fieldErrors: { birthday: DATE_PROBLEMS.half, anniversary: DATE_PROBLEMS.impossible } });
    expect(parseSpecialDays(form({ birthday_day: "29", birthday_month: "2" })).ok).toBe(true);
  });
  it("29 February falls on 28 February only in a year without one", () => {
    const d = { month: 2, day: 29 };
    expect([fallsOn(d, "2027-02-28"), fallsOn(d, "2027-03-01"), fallsOn(d, "2028-02-28"), fallsOn(d, "2028-02-29")]).toEqual([true, false, false, true]);
  });
  it("uses the India date", () => {
    expect(indiaDate(new Date("2027-03-13T18:29:00Z"))).toBe("2027-03-13");
    expect(indiaDate(new Date("2027-03-13T18:31:00Z"))).toBe("2027-03-14");
  });
});

describe("the alert", () => {
  it("one email with a birthday and an anniversary, the coming days, and never a second copy", async () => {
    const t = setup();
    await t.admin.saveSpecialDays(t.store.state.people[0].id, { birthday: { month: 3, day: 14 }, anniversary: { month: 3, day: 18 } });
    await t.admin.saveSpecialDays(t.store.state.people[1].id, { birthday: null, anniversary: { month: 3, day: 14 } });
    await t.admin.saveSpecialDays(t.store.state.people[2].id, { birthday: { month: 3, day: 14 }, anniversary: null });
    expect(await t.run()).toBe("sent");
    expect(await t.run()).toBe("already_sent");
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({ to: "vpe@example.com", subject: "Birthday today: Asha Testmember. Anniversary today: Ravi Testmember" });
    expect(t.sent[0].text).toContain("https://api.whatsapp.com/send?phone=919000000001&text=Happy%20birthday");
    expect(t.sent[0].text).toContain("- 18 March: Asha Testmember (wedding anniversary)");
    expect(t.sent[0].text).not.toContain("Alumni");
  });
  it("the WhatsApp wish link keeps its emoji: api.whatsapp.com, not wa.me, with the whole wish encoded", () => {
    for (const [kind, emoji] of [["birthday", "🎂"], ["anniversary", "💐"]] as const) {
      const e = { name: "Asha Testmember", kind, phone: "90000 00001" };
      const url = new URL(wishLink(e) ?? "");
      expect(url.origin + url.pathname).toBe("https://api.whatsapp.com/send");
      expect(url.searchParams.get("phone")).toBe("919000000001");
      expect(url.searchParams.get("text")).toBe(wishText(e));
      expect(url.searchParams.get("text")).toContain(emoji);
    }
  });
  it("sends nothing when nobody has a day, or with no address", async () => {
    const t = setup();
    expect(await t.run()).toBe("nothing_today");
    await t.admin.saveSettings([{ key: ALERT_EMAIL_KEY, value: "", isPublic: false }]);
    expect(await t.run()).toBe("off");
    expect(t.sent).toHaveLength(0);
  });
  it("a failed send goes again on the later run", async () => {
    const t = setup();
    await t.admin.saveSpecialDays(t.store.state.people[0].id, { birthday: { month: 3, day: 14 }, anniversary: null });
    t.setFail(true);
    expect(await t.run()).toBe("failed");
    expect(t.store.state.special_day_alerts[0]).toMatchObject({ status: "failed", error_code: "resend_500" });
    t.setFail(false);
    expect(await t.run(new Date("2027-03-14T05:30:00Z"))).toBe("sent");
  });
  it("without mail settings it claims nothing", async () => {
    const claim = vi.fn();
    expect(await runSpecialDaysJob({ store: { claim, mark: vi.fn() } as SpecialDaysStore, mail: null, from: null, siteUrl: null, log: () => {} })).toBe("not_configured");
    expect(claim).not.toHaveBeenCalled();
  });
  it("a name cannot break the subject into lines, and a missing phone gives no link", () => {
    const e = { name: "Asha\r\nBcc: x", kind: "birthday" as const, date: "2027-03-14", phone: null };
    expect(alertEmail({ today: [e], upcoming: [], siteUrl: "https://club.example.com" }).subject).not.toMatch(/[\r\n]/);
    expect(wishLink(e)).toBeNull();
  });
});

describe("who can read and save", () => {
  it("a member saves only their own; clearing both removes the row; a non-admin login sees no list", async () => {
    const t = setup();
    const me = new FakeMemberData(t.store, LOGIN, () => NOW);
    await me.setMySpecialDays({ birthday: { month: 7, day: 1 }, anniversary: null });
    expect(await me.mySpecialDays()).toEqual({ birthday: { month: 7, day: 1 }, anniversary: null });
    expect(t.store.state.member_special_days.map((r) => r.person_id)).toEqual([t.store.state.people[0].id]);
    expect(t.store.state.audit_log.at(-1)).toMatchObject({ actor: LOGIN, table_name: "member_special_days", action: "insert" });
    const other = new FakeAdminData(t.store, FAKE_MEMBER.id, () => NOW);
    expect(await other.listSpecialDays()).toEqual([]);
    await expect(other.saveSpecialDays(t.store.state.people[0].id, { birthday: null, anniversary: null })).rejects.toMatchObject({ code: "not_allowed" });
    await me.setMySpecialDays({ birthday: null, anniversary: null });
    expect(t.store.state.member_special_days).toEqual([]);
    expect(await new FakeMemberData(t.store, FAKE_MEMBER.id).mySpecialDays()).toBeNull();
  });
});

describe("the database door", () => {
  it("passes the secret, maps the answer, and refuses one it does not know", async () => {
    const answer = { status: "send", date: "2027-03-14", to: "vpe@example.com", today: [{ name: "Asha", kind: "birthday", date: "2027-03-14", phone: null }], upcoming: [{ name: "Ravi", kind: "anniversary", date: "2027-03-18" }] };
    const rpc = vi.fn(async () => ({ data: answer as unknown, error: null }));
    const store = new SupabaseSpecialDaysStore({ rpc } as never, "test-secret");
    expect(await store.claim()).toMatchObject({ status: "send", upcoming: [{ name: "Ravi", phone: null }] });
    expect(rpc).toHaveBeenCalledWith("special_days_job_claim", { p_secret: "test-secret" });
    rpc.mockResolvedValue({ data: { status: "send" }, error: null });
    await expect(store.claim()).rejects.toThrow("special_days_bad_response");
  });
});

describe("the schedule", () => {
  it("runs around 7 and 11 AM India time, each once a day (the Hobby plan's limit)", () => {
    const { crons } = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8")) as { crons: { path: string; schedule: string }[] };
    expect(crons.filter((c) => c.path === "/api/cron/special-days").map((c) => c.schedule)).toEqual(["30 1 * * *", "30 5 * * *"]);
  });
});
