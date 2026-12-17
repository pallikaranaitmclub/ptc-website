import { describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import type { AdminContext } from "@/lib/admin/auth";
import { FakeAdminData } from "@/lib/admin/fake-data";
import { FAKE_ADMIN, FAKE_MEMBER } from "@/lib/admin/fake-users";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { FakeStore } from "@/lib/forms/backend/fake";

/**
 * The guest follow-up on the admin screens: the stage buttons (Came,
 * Came again, Joined, each with a date, audited) and the switch
 * "Send guest emails" (off by default, private, audited, independent of
 * the weekly switch). Invented names and example.com addresses.
 */

const ctx = vi.hoisted(() => ({ current: { state: "signed_out" } as AdminContext }));
vi.mock("@/lib/admin/auth", () => ({ getAdminContextForAction: async () => ctx.current }));

import { saveGuestSwitch, setGuestStage } from "./guests";

const G = "33333333-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-17T05:30:00Z");

function setup() {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }],
    guest_registrations: [
      { id: G, full_name: "Kavin Guesttest", phone: "+91 90000 00081", email: "kavin.test@example.com", visit_date: "2026-12-13", heard_from: null, consent_at: "2026-12-10T05:00:00.000Z", alert_status: "sent", created_at: "2026-12-10T05:00:00.000Z" },
    ],
  });
  ctx.current = { state: "admin", user: { id: FAKE_ADMIN.id, email: "admin.test@example.com" }, data: new FakeAdminData(store, FAKE_ADMIN.id, () => NOW) };
  return store;
}

const form = (values: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
};



describe("setGuestStage", () => {
  it("marks a guest as Came on a date, audited, and says so in plain words", async () => {
    const store = setup();
    expect(await setGuestStage(IDLE, form({ id: G, stage: "came", date: "2026-12-13" }))).toMatchObject({ status: "ok", message: "Kavin Guesttest is marked as Came (13 December 2026)." });
    expect(store.state.guest_registrations[0]).toMatchObject({ stage: "came", came_on: "2026-12-13" });
    expect(store.state.audit_log.at(-1)).toMatchObject({ table_name: "guest_registrations", row_id: G });
  });

  it("refuses a bad stage, a bad date or a date far ahead, touching nothing", async () => {
    const store = setup();
    for (const values of [
      { id: G, stage: "vip", date: "2026-12-13" },
      { id: G, stage: "came", date: "13/12/2026" },
      { id: G, stage: "came", date: "2026-02-30" },
      { id: G, stage: "came", date: "2027-06-01" },
      { id: "not-a-uuid", stage: "came", date: "2026-12-13" },
    ]) {
      expect(await setGuestStage(IDLE, form(values))).toMatchObject({ status: "error" });
    }
    expect(store.state.guest_registrations[0].stage ?? "registered").toBe("registered");
  });

  it("can put a guest back to Registered (no date needed)", async () => {
    const store = setup();
    await setGuestStage(IDLE, form({ id: G, stage: "came", date: "2026-12-13" }));
    expect(await setGuestStage(IDLE, form({ id: G, stage: "registered" }))).toMatchObject({ status: "ok" });
    expect(store.state.guest_registrations[0].stage).toBe("registered");
  });

  it("refuses without an admin session", async () => {
    const store = setup();
    ctx.current = { state: "signed_out" };
    expect(await setGuestStage(IDLE, form({ id: G, stage: "came", date: "2026-12-13" }))).toEqual({ status: "error", message: ADMIN_MESSAGES.signedOut, fieldErrors: {} });
    ctx.current = { state: "admin", user: { id: FAKE_MEMBER.id, email: null }, data: new FakeAdminData(store, FAKE_MEMBER.id, () => NOW) };
    expect(await setGuestStage(IDLE, form({ id: G, stage: "came", date: "2026-12-13" }))).toMatchObject({ status: "error" });
    expect(store.state.guest_registrations[0].stage ?? "registered").toBe("registered");
  });
});

describe("saveGuestSwitch", () => {
  it("turns the guest emails on and off as a private, audited setting, separate from the weekly switch", async () => {
    const store = setup();
    expect(await saveGuestSwitch(IDLE, form({ guest_emails_on: "on" }))).toMatchObject({ status: "ok" });
    expect(store.state.site_settings.find((r) => r.key === "guest.emails_on")).toEqual({ key: "guest.emails_on", value: true, is_public: false });
    expect(store.state.site_settings.some((r) => r.key === "weekly.emails_on")).toBe(false);
    expect(store.state.audit_log.at(-1)).toMatchObject({ table_name: "site_settings", row_id: "guest.emails_on" });
    expect(await saveGuestSwitch(IDLE, form({}))).toMatchObject({ status: "ok" });
    expect(store.state.site_settings.find((r) => r.key === "guest.emails_on")?.value).toBe(false);
  });

  it("refuses without an admin session", async () => {
    const store = setup();
    ctx.current = { state: "signed_out" };
    expect(await saveGuestSwitch(IDLE, form({ guest_emails_on: "on" }))).toMatchObject({ status: "error" });
    expect(store.state.site_settings.some((r) => r.key === "guest.emails_on")).toBe(false);
  });
});
