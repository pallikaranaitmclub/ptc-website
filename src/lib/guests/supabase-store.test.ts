/**
 * The guest job's Supabase store: which door it calls with what, and how
 * the answers and errors map (20261220090000_guest_invites.sql). A stub
 * stands in for supabase-js; the doors are tested in
 * supabase/tests/24_guest_invites_test.sql. Invented names only.
 */
import { describe, expect, it, vi } from "vitest";
import { SupabaseGuestStore } from "./supabase-store";

const SECRET = "test-cron-secret-not-real-0123456789";

function stub(answer: { data?: unknown; error?: unknown }) {
  const rpc = vi.fn(async () => ({ data: answer.data ?? null, error: answer.error ?? null }));
  return { rpc, store: new SupabaseGuestStore({ rpc } as never, SECRET) };
}

const DOOR_STATE = {
  enabled: true,
  registrations: [
    { id: "r1", full_name: "Priya Testguest", email: "priya.test@example.com", visit_date: "2027-01-03", stage: "came", came_on: "2027-01-03", opted_in: true, token: "a".repeat(64), room_code: "0123456789abcdef" },
  ],
  log: [{ registration_id: "r1", message: "welcome", status: "sent", updated_at: "2026-12-29T13:00:05+00:00" }],
};

describe("SupabaseGuestStore", () => {
  it("reads the state through guest_job_state with the secret", async () => {
    const { rpc, store } = stub({ data: DOOR_STATE });
    const s = await store.state();
    expect(rpc).toHaveBeenCalledWith("guest_job_state", { p_secret: SECRET });
    expect(s).toEqual({
      enabled: true,
      registrations: [
        { id: "r1", fullName: "Priya Testguest", email: "priya.test@example.com", visitDate: "2027-01-03", stage: "came", cameOn: "2027-01-03", optedIn: true, token: "a".repeat(64), roomCode: "0123456789abcdef" },
      ],
      log: [{ registrationId: "r1", message: "welcome", status: "sent", updatedAt: "2026-12-29T13:00:05.000Z" }],
    });
  });

  it("claims, marks and records through their doors", async () => {
    const { rpc, store } = stub({ data: true });
    expect(await store.claim("r1", "thank_you")).toBe(true);
    expect(rpc).toHaveBeenCalledWith("guest_job_claim", { p_secret: SECRET, p_registration_id: "r1", p_message: "thank_you" });
    await store.mark("r1", "thank_you", false, "resend_500");
    expect(rpc).toHaveBeenCalledWith("guest_job_mark", { p_secret: SECRET, p_registration_id: "r1", p_message: "thank_you", p_ok: false, p_code: "resend_500" });
    await store.recordRun({ outcome: "some_failed", sent: 1, failed: 1, codes: ["resend_500"] });
    expect(rpc).toHaveBeenCalledWith("guest_job_record_run", { p_secret: SECRET, p_outcome: "some_failed", p_sent: 1, p_failed: 1, p_codes: ["resend_500"] });
  });

  it("turns door errors into short codes and refuses an answer that is not the door's", async () => {
    await expect(stub({ error: { code: "PT403", message: "bad_secret" } }).store.state()).rejects.toMatchObject({ code: "bad_secret" });
    await expect(stub({ error: { message: "TypeError: fetch failed" } }).store.state()).rejects.toMatchObject({ code: "unavailable" });
    await expect(stub({ data: { enabled: true } }).store.state()).rejects.toMatchObject({ code: "bad_response" });
    await expect(stub({ data: "yes" }).store.claim("r1", "welcome")).rejects.toMatchObject({ code: "bad_response" });
  });
});
