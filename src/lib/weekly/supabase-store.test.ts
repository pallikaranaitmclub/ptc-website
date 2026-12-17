/**
 * The weekly job's Supabase store: which door it calls with what, and how
 * the doors' answers and errors map (20261219090000_weekly_emails.sql). A
 * stub stands in for supabase-js; the doors themselves are tested in
 * supabase/tests/23_weekly_emails_test.sql. Invented names only.
 */
import { describe, expect, it, vi } from "vitest";
import { SupabaseWeeklyStore } from "./supabase-store";

const SECRET = "test-cron-secret-not-real-0123456789";

function stub(answer: { data?: unknown; error?: unknown }) {
  const rpc = vi.fn(async () => ({ data: answer.data ?? null, error: answer.error ?? null }));
  return { rpc, store: new SupabaseWeeklyStore({ rpc } as never, SECRET) };
}

const DOOR_STATE = {
  enabled: true,
  meetings: [
    { id: "m1", number: 106, title: "Meeting #106", theme: null, starts_at: "2027-01-03T10:30:00+00:00", ends_at: null, venue_override: null, agenda_plan: null },
    { id: "m2", number: 150, title: "Meeting #150", theme: null, starts_at: "2027-01-06T10:30:00+00:00", ends_at: null, venue_override: null, agenda_plan: null },
  ],
  slots: [
    { id: "s1", meeting_id: "m1", role_name: "Timer", person_id: "p1", holder_name: "Asha Testmember", guest: false, speech_title: null, pathways_path: null, pathways_level: null, project: null, minutes_min: null, minutes_max: null, word: null, idiom: null, quote: null, theme: null },
    { id: "s2", meeting_id: "m1", role_name: "Prepared Speaker 1", person_id: null, holder_name: null, guest: false, speech_title: "Title", pathways_path: null, pathways_level: 2, project: null, minutes_min: 5, minutes_max: 7, word: null, idiom: null, quote: null, theme: null },
    { id: "s3", meeting_id: "m2", role_name: "General Evaluator", person_id: null, holder_name: null, guest: false, speech_title: null, pathways_path: null, pathways_level: null, project: null, minutes_min: null, minutes_max: null, word: null, idiom: null, quote: null, theme: null },
  ],
  people: [{ id: "p1", full_name: "Asha Testmember", email: "asha.test@example.com", token: "a".repeat(64) }],
  log: [
    { meeting_id: "m1", message: "roles_open", person_id: "p1", status: "sent", updated_at: "2026-12-28T13:00:05+00:00" },
    { meeting_id: "m2", message: "roles_open", person_id: "p1", status: "failed", updated_at: "2026-12-31T13:00:05+00:00" },
  ],
};

describe("SupabaseWeeklyStore", () => {
  it("reads the state through weekly_job_state with the secret", async () => {
    const { rpc, store } = stub({ data: DOOR_STATE });
    const s = await store.state();
    expect(rpc).toHaveBeenCalledWith("weekly_job_state", { p_secret: SECRET });
    expect(s.enabled).toBe(true);
    expect(s.meetings[0]).toMatchObject({ id: "m1", number: 106, startsAt: "2027-01-03T10:30:00.000Z", status: "published", roleBooking: "site" });
    expect(s.slots[0]).toMatchObject({ meetingId: "m1", roleName: "Timer", personId: "p1", holderName: "Asha Testmember" });
    expect(s.slots[1].details).toMatchObject({ speechTitle: "Title", pathwaysLevel: 2, minutesMin: 5, minutesMax: 7 });
    expect(s.people).toEqual([{ id: "p1", fullName: "Asha Testmember", email: "asha.test@example.com", kind: "member", weeklyEmails: true, token: "a".repeat(64) }]);
    expect(s.meetings.map((m) => m.number)).toEqual([106, 150]);
    expect(s.slots.map((x) => [x.id, x.meetingId])).toEqual([
      ["s1", "m1"],
      ["s2", "m1"],
      ["s3", "m2"],
    ]);
    expect(s.log).toEqual([
      { meetingId: "m1", message: "roles_open", personId: "p1", status: "sent", updatedAt: "2026-12-28T13:00:05.000Z" },
      { meetingId: "m2", message: "roles_open", personId: "p1", status: "failed", updatedAt: "2026-12-31T13:00:05.000Z" },
    ]);
  });

  it("claims, marks and records through their doors", async () => {
    const { rpc, store } = stub({ data: ["p1"] });
    expect(await store.claim("m1", "roles_open", ["p1", "p2"])).toEqual(["p1"]);
    expect(rpc).toHaveBeenCalledWith("weekly_job_claim", { p_secret: SECRET, p_meeting_id: "m1", p_message: "roles_open", p_person_ids: ["p1", "p2"] });
    await store.mark("m1", "roles_open", "p2", false, "resend_500");
    expect(rpc).toHaveBeenCalledWith("weekly_job_mark", { p_secret: SECRET, p_meeting_id: "m1", p_message: "roles_open", p_person_id: "p2", p_ok: false, p_code: "resend_500" });
    await store.recordRun({ outcome: "some_failed", meetingNumber: 106, message: "roles_open", sent: 1, failed: 1, codes: ["resend_500"] });
    expect(rpc).toHaveBeenCalledWith("weekly_job_record_run", {
      p_secret: SECRET,
      p_outcome: "some_failed",
      p_meeting_number: 106,
      p_message: "roles_open",
      p_sent: 1,
      p_failed: 1,
      p_codes: ["resend_500"],
    });
  });

  it("turns door errors into short codes", async () => {
    await expect(stub({ error: { code: "PT403", message: "bad_secret" } }).store.state()).rejects.toMatchObject({ code: "bad_secret" });
    await expect(stub({ error: { code: "PT403", message: "weekly_job_not_configured" } }).store.state()).rejects.toMatchObject({ code: "weekly_job_not_configured" });
    await expect(stub({ error: { code: "PT404", message: "meeting_not_found" } }).store.claim("m", "roles_open", [])).rejects.toMatchObject({ code: "meeting_not_found" });
    await expect(stub({ error: { message: "TypeError: fetch failed" } }).store.state()).rejects.toMatchObject({ code: "unavailable" });
    await expect(stub({ error: { code: "PT400", message: "Some Long Message with a Name" } }).store.state()).rejects.toMatchObject({ code: "unavailable" });
  });

  it("an answer that is not the door's is refused", async () => {
    await expect(stub({ data: { enabled: "yes" } }).store.state()).rejects.toMatchObject({ code: "bad_response" });
  });
});
