import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { FakeStore } from "@/lib/forms/backend/fake";
import { FakeAdminData } from "./fake-data";
import { SupabaseAdminData } from "./supabase-data";

/**
 * The admin Feedback screen's data: the rating summary per meeting
 * (admin_meeting_rating_summary), the ratings and slips (admins read and
 * delete them through RLS; a delete is audited), and the room codes the
 * guests screen puts in the thank-you WhatsApp text. Invented names.
 */

const ADMIN = "00000000-0000-4000-8000-00000000a001";
const MEMBER = "00000000-0000-4000-8000-00000000a002";
const M1 = "00000000-0000-4000-8000-000000000106";
const M2 = "00000000-0000-4000-8000-000000000107";
const SPEAKER = "00000000-0000-4000-8000-000000000101";
const at = "2026-12-13T08:00:00.000Z";

function store() {
  const meeting = (id: string, number: number, starts_at: string, status: "published" | "draft" = "published") => ({ id, number, title: `Meeting #${number}`, theme: null, starts_at, ends_at: null, status, kind: "regular" as const, venue_override: null, agenda: null });
  return new FakeStore(null, {
    admin_users: [{ user_id: ADMIN, added_by: null, created_at: at }],
    meetings: [meeting(M1, 106, "2026-12-13T10:15:00.000Z"), meeting(M2, 107, "2026-12-20T10:15:00.000Z", "draft")],
    people: [{ id: SPEAKER, full_name: "Slip Speaker Test", bio: null, photo_path: null, phone: null, email: null, consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false }],
    meeting_rooms: [
      { meeting_id: M1, code: "0123456789abcdef", voting_status: "closed", voting_opened_at: null, voting_closed_at: null },
      { meeting_id: M2, code: "fedcba9876543210", voting_status: "not_open", voting_opened_at: null, voting_closed_at: null },
    ],
    feedback_slips: [
      { id: "00000000-0000-4000-8000-0000000005a1", meeting_id: M1, speaker_person_id: SPEAKER, went_well: "Clear", try_next: null, writer_name: null, created_at: at },
    ],
    meeting_ratings: [
      { id: "00000000-0000-4000-8000-0000000005b1", meeting_id: M1, stars: 5, enjoyed: "Fun", improve: null, come_again: "yes", name: null, is_member: false, created_at: at, updated_at: at },
      { id: "00000000-0000-4000-8000-0000000005b2", meeting_id: M1, stars: 4, enjoyed: null, improve: "Time", come_again: null, name: "Rater Test", is_member: true, created_at: at, updated_at: at },
    ],
  });
}

describe("FakeAdminData feedback", () => {
  it("summarises ratings per meeting: average to 2 places, member and guest counts", async () => {
    const data = new FakeAdminData(store(), ADMIN);
    expect(await data.ratingSummary()).toEqual([{ meetingId: M1, meetingNumber: 106, meetingTitle: "Meeting #106", startsAt: "2026-12-13T10:15:00.000Z", ratings: 2, averageStars: 4.5, memberRatings: 1, guestRatings: 1 }]);
  });

  it("lists ratings and slips, all or for one meeting, with the speaker's name", async () => {
    const data = new FakeAdminData(store(), ADMIN);
    const all = await data.listFeedback(null);
    expect(all.ratings).toHaveLength(2);
    expect(all.slips).toEqual([{ id: "00000000-0000-4000-8000-0000000005a1", meetingId: M1, meetingNumber: 106, speakerName: "Slip Speaker Test", wentWell: "Clear", tryNext: null, writerName: null, createdAt: at }]);
    expect((await data.listFeedback(M2)).ratings).toEqual([]);
  });

  it("deletes a slip and a rating, each audited; a non-admin reads nothing and cannot delete", async () => {
    const s = store();
    const other = new FakeAdminData(s, MEMBER);
    expect((await other.listFeedback(null)).slips).toEqual([]);
    await expect(other.deleteFeedbackSlip("00000000-0000-4000-8000-0000000005a1")).rejects.toMatchObject({ code: "not_allowed" });
    await expect(other.ratingSummary()).rejects.toMatchObject({ code: "not_allowed" });
    const data = new FakeAdminData(s, ADMIN);
    await data.deleteFeedbackSlip("00000000-0000-4000-8000-0000000005a1");
    await data.deleteMeetingRating("00000000-0000-4000-8000-0000000005b1");
    await expect(data.deleteMeetingRating("00000000-0000-4000-8000-0000000005b1")).rejects.toMatchObject({ code: "not_found" });
    expect(s.state.feedback_slips).toHaveLength(0);
    expect(s.state.meeting_ratings).toHaveLength(1);
    expect(s.state.audit_log.map((a) => `${a.table_name}:${a.action}`)).toEqual(["feedback_slips:delete", "meeting_ratings:delete"]);
  });

  it("gives the room code of each published meeting", async () => {
    expect(await new FakeAdminData(store(), ADMIN).meetingRoomCodes()).toEqual([{ meetingId: M1, number: 106, startsAt: "2026-12-13T10:15:00.000Z", code: "0123456789abcdef" }]);
  });
});

describe("SupabaseAdminData feedback", () => {
  it("reads the summary through admin_meeting_rating_summary, numbers as numbers", async () => {
    const db = {
      rpc: async (fn: string) => ({
        data: fn === "admin_meeting_rating_summary" ? [{ meeting_id: M1, meeting_number: 106, meeting_title: "Meeting #106", starts_at: "2026-12-13T10:15:00+00:00", ratings: "2", average_stars: "4.50", member_ratings: "1", guest_ratings: "1" }] : null,
        error: null,
      }),
    };
    const data = new SupabaseAdminData(db as unknown as SupabaseClient, ADMIN);
    expect(await data.ratingSummary()).toEqual([{ meetingId: M1, meetingNumber: 106, meetingTitle: "Meeting #106", startsAt: "2026-12-13T10:15:00.000Z", ratings: 2, averageStars: 4.5, memberRatings: 1, guestRatings: 1 }]);
  });
});
