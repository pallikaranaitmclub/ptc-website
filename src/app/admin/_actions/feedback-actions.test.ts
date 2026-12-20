import { describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import type { AdminContext } from "@/lib/admin/auth";
import { FakeAdminData } from "@/lib/admin/fake-data";
import { FAKE_ADMIN, FAKE_MEMBER } from "@/lib/admin/fake-users";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { FakeStore } from "@/lib/forms/backend/fake";

/** The admin Feedback screen's deletes: admins only, audited, in plain words. Invented names. */

const ctx = vi.hoisted(() => ({ current: { state: "signed_out" } as AdminContext }));
vi.mock("@/lib/admin/auth", () => ({ getAdminContextForAction: async () => ctx.current }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { deleteFeedbackSlip, deleteMeetingRating } from "./feedback";

const SLIP = "00000000-0000-4000-8000-0000000005a1";
const RATING = "00000000-0000-4000-8000-0000000005b1";
const M = "00000000-0000-4000-8000-000000000106";
const at = "2026-12-13T08:00:00.000Z";

function setup(user = FAKE_ADMIN) {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: at }],
    feedback_slips: [{ id: SLIP, meeting_id: M, speaker_person_id: "p", went_well: "Rude words here", try_next: null, writer_name: null, created_at: at }],
    meeting_ratings: [{ id: RATING, meeting_id: M, stars: 1, enjoyed: null, improve: "Spam", come_again: null, name: null, is_member: false, created_at: at, updated_at: at }],
  });
  ctx.current = { state: "admin", user: { id: user.id, email: user.email }, data: new FakeAdminData(store, user.id) };
  return store;
}
const form = (id: string) => {
  const fd = new FormData();
  fd.set("id", id);
  return fd;
};

describe("feedback deletes", () => {
  it("an admin deletes a slip and a rating; each is audited", async () => {
    const store = setup();
    expect(await deleteFeedbackSlip(IDLE, form(SLIP))).toMatchObject({ status: "ok", message: "Deleted. The slip is gone." });
    expect(await deleteMeetingRating(IDLE, form(RATING))).toMatchObject({ status: "ok", message: "Deleted. The rating is gone." });
    expect(store.state.audit_log.map((a) => a.table_name)).toEqual(["feedback_slips", "meeting_ratings"]);
  });

  it("a bad id or a missing row says so; a non-admin is refused", async () => {
    setup();
    expect(await deleteFeedbackSlip(IDLE, form("nope"))).toMatchObject({ status: "error" });
    await deleteFeedbackSlip(IDLE, form(SLIP));
    expect(await deleteFeedbackSlip(IDLE, form(SLIP))).toMatchObject({ status: "error", message: expect.stringMatching(/not found/) });
    ctx.current = { state: "not_admin", user: { id: FAKE_MEMBER.id, email: FAKE_MEMBER.email } };
    expect(await deleteMeetingRating(IDLE, form(RATING))).toMatchObject({ status: "error", message: ADMIN_MESSAGES.notAdmin });
  });
});
