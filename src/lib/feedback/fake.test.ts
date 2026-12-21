import { describe, expect, it } from "vitest";
import { FakeStore, type FakeMeetingRow, type FakePersonRow, type FakeRoleSlotRow } from "@/lib/forms/backend/fake";
import { FakeRoomGate, FakeRoomSession } from "./fake";
import { isRoomError, type RoomErrorReason } from "./types";

/**
 * The fake feedback and voting doors copy 20261221090000_feedback_voting.sql
 * (the SQL tests are supabase/tests/25_feedback_voting_test.sql). Invented
 * names only. The clock: 11:00 AM India time on the meeting day.
 */

const SECRET = "test-gate";
const CODE = "0123456789abcdef";
const OLD_CODE = "fedcba9876543210";
const MEETING = "00000000-0000-4000-8000-000000000106";
const OLD_MEETING = "00000000-0000-4000-8000-000000000090";
const NOW = new Date("2026-12-13T05:30:00.000Z"); // Sun 13 Dec, 11:00 India
const pid = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const uid = (n: number) => `00000000-0000-4000-8000-0000000002${String(n).padStart(2, "0")}`;
const TOKEN = "a".repeat(43);
const TOKEN2 = "b".repeat(43);

function person(n: number, name: string, login: number | null = null): FakePersonRow {
  return { id: pid(n), full_name: name, bio: null, photo_path: null, phone: null, email: null, consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, auth_user_id: login === null ? null : uid(login) };
}
const meeting = (id: string, number: number, starts_at: string, extra: Partial<FakeMeetingRow> = {}): FakeMeetingRow => ({
  id, number, title: `Meeting #${number}`, theme: null, starts_at, ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: null, role_booking: "site", ...extra,
});
const slot = (n: number, role_name: string, person_id: string | null, guest_name: string | null = null): FakeRoleSlotRow => ({
  id: `00000000-0000-4000-8000-0000000003${String(n).padStart(2, "0")}`, meeting_id: MEETING, role_name, person_id, guest_name,
});

function setup(now = NOW) {
  const store = new FakeStore(null, {
    meetings: [meeting(MEETING, 106, "2026-12-13T05:00:00.000Z"), meeting(OLD_MEETING, 90, "2026-11-29T10:15:00.000Z")],
    people: [person(1, "Tmod Test", 1), person(2, "Speaker One Test", 2), person(3, "Evaluator Test", 3), person(4, "Member Test", 4), person(5, "No Login Speaker Test")],
    admin_users: [{ user_id: uid(9), added_by: null, created_at: "2026-11-01T00:00:00.000Z" }],
    meeting_rooms: [
      { meeting_id: MEETING, code: CODE, voting_status: "not_open", voting_opened_at: null, voting_closed_at: null },
      { meeting_id: OLD_MEETING, code: OLD_CODE, voting_status: "closed", voting_opened_at: null, voting_closed_at: null },
    ],
    meeting_role_slots: [
      slot(1, "Toastmaster of the Day", pid(1)),
      slot(2, "Prepared Speaker 1", pid(2)),
      slot(3, "Prepared Speaker 2", null, "Guest Speaker Test"),
      slot(4, "Evaluator 1", pid(3)),
      slot(5, "General Evaluator", pid(4)),
      slot(6, "Table Topics Speaker 1", null, "Topics Guest Test"),
      slot(7, "Timer", null),
      slot(8, "Educational Speaker", pid(5)),
    ],
  });
  let clock = now;
  const at = () => clock;
  const gate = new FakeRoomGate(store, SECRET, at);
  const as = (login: number) => new FakeRoomSession(store, uid(login), at);
  return { store, gate, as, tmod: as(1), admin: as(9), setClock: (d: Date) => (clock = d) };
}

async function reason(p: Promise<unknown>): Promise<RoomErrorReason | "ok"> {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (isRoomError(e)) return e.detail ? (`${e.reason}:${e.detail}` as RoomErrorReason) : e.reason;
    throw e;
  }
}

async function openWithCandidates(t: ReturnType<typeof setup>) {
  expect(await t.tmod.fillCandidates(106)).toBe(7);
  expect(await t.tmod.setVoting(106, "open")).toBe("open");
  const room = (await t.gate.publicMeetingRoom(CODE))!;
  const cand = (category: string, name: string) => room.candidates.find((c) => c.category === category && c.name === name)!.candidateId;
  return { room, cand };
}

describe("the room read door", () => {
  it("is null for an unknown, malformed, draft or expired code, the same for all", async () => {
    const t = setup();
    expect(await t.gate.publicMeetingRoom("0000000000000000")).toBeNull();
    expect(await t.gate.publicMeetingRoom("NOT-A-CODE")).toBeNull();
    expect(await t.gate.publicMeetingRoom(OLD_CODE)).toBeNull(); // 29 Nov + 7 days is past
    t.store.state.meetings[0].status = "draft";
    expect(await t.gate.publicMeetingRoom(CODE)).toBeNull();
  });

  it("shows a room before its day with the window shut, and no slip targets", async () => {
    const t = setup(new Date("2026-12-11T05:30:00.000Z"));
    const room = await t.gate.publicMeetingRoom(CODE);
    expect(room).toMatchObject({ meetingNumber: 106, windowOpen: false, indiaDate: "2026-12-13", windowEndsOn: "2026-12-20", checkInOpen: false, votingStatus: "not_open", membersOnly: false, candidates: [], slipTargets: [] });
  });

  it("slip targets are the meeting's speakers who are members with a login, from the roles, by slot id (no ballot needed)", async () => {
    const t = setup();
    const room = (await t.gate.publicMeetingRoom(CODE))!;
    expect(t.store.state.vote_candidates).toEqual([]);
    expect(room.slipTargets).toEqual([{ targetId: slot(2, "", null).id, fullName: "Speaker One Test" }]);
    expect(JSON.stringify(room)).not.toContain(pid(2));
  });

  it("a T360 meeting's slip targets are the booked T360 speech roles of its India date linked to a member with a login", async () => {
    const t = setup();
    t.store.state.meetings[0].role_booking = "t360";
    t.store.state.t360_meetings.push({ t360_meeting_id: "t360-106", meeting_date: "2026-12-13", t360_number: null, start_time: null, end_time: null, agenda_url: null });
    t.store.state.meeting_roles.push(
      { id: "00000000-0000-4000-8000-000000000401", t360_role_id: "r1", t360_meeting_id: "t360-106", role_name: "Ice Breaker Speech 1", classification: null, status: "booked", t360_name: null, person_id: pid(4) },
      { id: "00000000-0000-4000-8000-000000000402", t360_role_id: "r2", t360_meeting_id: "t360-106", role_name: "Keynote Speaker", classification: null, status: "booked", t360_name: null, person_id: pid(5) },
      { id: "00000000-0000-4000-8000-000000000403", t360_role_id: "r3", t360_meeting_id: "t360-106", role_name: "Timer", classification: null, status: "booked", t360_name: null, person_id: pid(3) },
    );
    const room = (await t.gate.publicMeetingRoom(CODE))!;
    expect(room.slipTargets).toEqual([{ targetId: "00000000-0000-4000-8000-000000000401", fullName: "Member Test" }]);
    await t.gate.roomSubmitSlip({ gateSecret: SECRET, ipHash: "ip1", code: CODE, targetId: "00000000-0000-4000-8000-000000000401", wentWell: "Good", tryNext: null, writerName: null });
    expect(t.store.state.feedback_slips.at(-1)).toMatchObject({ speaker_person_id: pid(4) });
  });

  it("lists candidates only while voting is open", async () => {
    const t = setup();
    await t.tmod.fillCandidates(106);
    let room = (await t.gate.publicMeetingRoom(CODE))!;
    expect(room.candidates).toEqual([]);
    await t.tmod.setVoting(106, "open");
    room = (await t.gate.publicMeetingRoom(CODE))!;
    expect(room.candidates.map((c) => `${c.category}:${c.name}`)).toEqual([
      "best_speaker:Guest Speaker Test",
      "best_speaker:No Login Speaker Test",
      "best_speaker:Speaker One Test",
      "best_evaluator:Evaluator Test",
      "best_table_topics:Topics Guest Test",
      "best_role_player:Member Test",
      "best_role_player:Tmod Test",
    ]);
  });

  it("counts an open vote as closed 4 hours after the start", async () => {
    const t = setup();
    await openWithCandidates(t);
    t.setClock(new Date("2026-12-13T09:00:00.000Z"));
    expect((await t.gate.publicMeetingRoom(CODE))!.votingStatus).toBe("closed");
  });

  it("reports members only", async () => {
    const t = setup();
    t.store.state.site_settings.push({ key: "vote.members_only", value: true, is_public: false });
    expect((await t.gate.publicMeetingRoom(CODE))!.membersOnly).toBe(true);
  });
});

describe("guest votes", () => {
  const vote = (t: ReturnType<typeof setup>, over: Partial<Parameters<FakeRoomGate["roomCastVote"]>[0]> = {}, candidateId = "") =>
    t.gate.roomCastVote({ gateSecret: SECRET, ipHash: "ip1", code: CODE, ballotToken: TOKEN, category: "best_speaker", candidateId, ...over });

  it("checks the gate, then the token, the room, the vote state and the choice", async () => {
    const t = setup();
    expect(await reason(vote(t, { gateSecret: "wrong" }))).toBe("gate");
    expect(await reason(vote(t, { ballotToken: "short" }))).toBe("invalid_input:ballot_token");
    expect(await reason(vote(t, { code: "0000000000000000" }))).toBe("room_not_found");
    expect(await reason(vote(t))).toBe("voting_not_open");
    const { cand } = await openWithCandidates(t);
    expect(await reason(vote(t, { category: "best_evaluator" }, cand("best_speaker", "Speaker One Test")))).toBe("invalid_input:candidate_id");
    t.store.state.site_settings.push({ key: "vote.members_only", value: true, is_public: false });
    expect(await reason(vote(t, {}, cand("best_speaker", "Speaker One Test")))).toBe("members_only");
  });

  it("one vote per ballot and category; voting again replaces it", async () => {
    const t = setup();
    const { cand } = await openWithCandidates(t);
    await vote(t, {}, cand("best_speaker", "Speaker One Test"));
    await vote(t, {}, cand("best_speaker", "Guest Speaker Test"));
    expect(await t.gate.roomMyVotes({ gateSecret: SECRET, code: CODE, ballotToken: TOKEN })).toEqual([{ category: "best_speaker", candidateId: cand("best_speaker", "Guest Speaker Test") }]);
    expect(await t.gate.roomMyVotes({ gateSecret: SECRET, code: CODE, ballotToken: TOKEN2 })).toEqual([]);
    const results = await t.tmod.voteResults(106);
    expect(results.filter((r) => r.votes > 0).map((r) => `${r.name}:${r.votes}`)).toEqual(["Guest Speaker Test:1"]);
    expect(results.every((r) => r.notInTime === false)).toBe(true);
    expect(t.store.state.vote_ballots[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(t.store.state)).not.toContain(TOKEN);
  });

  it("counts only new ballots against the hourly limit of 60 per ip", async () => {
    const t = setup();
    const { cand } = await openWithCandidates(t);
    const c = cand("best_speaker", "Speaker One Test");
    for (let i = 0; i < 60; i++) await vote(t, { ballotToken: `t${String(i).padStart(40, "0")}` }, c);
    expect(await reason(vote(t, { ballotToken: "z".repeat(40) }, c))).toBe("rate_limited");
    expect(await reason(vote(t, { ballotToken: `t${String(0).padStart(40, "0")}` }, c))).toBe("ok");
  });
});

describe("slips and ratings", () => {
  it("a slip goes to a speaker who is a member with a login, with at least one answer, within the limits", async () => {
    const t = setup();
    await t.tmod.fillCandidates(106);
    const room = (await t.gate.publicMeetingRoom(CODE))!;
    const speaker = room.slipTargets[0].targetId;
    const slip = (over: Record<string, unknown> = {}) =>
      t.gate.roomSubmitSlip({ gateSecret: SECRET, ipHash: "ip1", code: CODE, targetId: speaker, wentWell: "Clear voice", tryNext: null, writerName: null, ...over });
    expect(await reason(slip({ wentWell: "  ", tryNext: "" }))).toBe("invalid_input:feedback");
    expect(await reason(slip({ wentWell: "x".repeat(501) }))).toBe("invalid_input:went_well");
    expect(await reason(slip({ writerName: "n".repeat(101) }))).toBe("invalid_input:writer_name");
    const speakerCandidate = (await t.admin.memberMeetingRoom(106)).candidates.find((c) => c.name === "Speaker One Test")!.candidateId;
    expect(await reason(slip({ targetId: speakerCandidate }))).toBe("invalid_input:target_id");
    expect(await reason(slip({ targetId: slot(3, "", null).id }))).toBe("invalid_input:target_id"); // a guest speaker
    expect(await reason(slip({ targetId: slot(8, "", null).id }))).toBe("invalid_input:target_id"); // no login
    expect(await reason(slip({ targetId: slot(4, "", null).id }))).toBe("invalid_input:target_id"); // an evaluator
    expect(await reason(slip({ wentWell: "Line one\r\nLine two", writerName: "  Kind   Guest  " }))).toBe("ok");
    expect(t.store.state.feedback_slips.at(-1)).toMatchObject({ speaker_person_id: pid(2), went_well: "Line one\nLine two", writer_name: "Kind Guest" });
    expect(await t.as(2).memberMyFeedbackSlips()).toMatchObject([{ meetingNumber: 106, wentWell: "Line one\nLine two", writerName: "Kind Guest" }]);
    expect(await t.as(3).memberMyFeedbackSlips()).toEqual([]);
  });

  it("a member's slip limit is keyed by a hash, never by their person id", async () => {
    const t = setup();
    const speaker = (await t.gate.publicMeetingRoom(CODE))!.slipTargets[0].targetId;
    await t.as(4).memberSubmitSlip(CODE, { targetId: speaker, wentWell: "Nice", tryNext: null, writerName: null });
    const keys = t.store.state.form_rate_limits.filter((r) => r.form === "feedback_slip").map((r) => r.ip_hash);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^member:[0-9a-f]{64}$/);
    expect(keys[0]).not.toContain(pid(4));
  });

  it("slips and ratings wait for the meeting day", async () => {
    const t = setup(new Date("2026-12-12T05:30:00.000Z"));
    expect(await reason(t.gate.roomRateMeeting({ gateSecret: SECRET, ipHash: "ip", code: CODE, ballotToken: TOKEN, stars: 5, enjoyed: null, improve: null, comeAgain: null, name: null }))).toBe("room_not_open");
  });

  it("rating again with the same token updates the same rating; a member rates as themselves", async () => {
    const t = setup();
    const rate = (stars: number) => t.gate.roomRateMeeting({ gateSecret: SECRET, ipHash: "ip", code: CODE, ballotToken: TOKEN, stars, enjoyed: "Fun", improve: null, comeAgain: "yes", name: null });
    expect(await reason(t.gate.roomRateMeeting({ gateSecret: SECRET, ipHash: "ip", code: CODE, ballotToken: TOKEN, stars: 6, enjoyed: null, improve: null, comeAgain: null, name: null }))).toBe("invalid_input:stars");
    const first = await rate(3);
    expect(await rate(5)).toBe(first);
    expect(t.store.state.meeting_ratings).toHaveLength(1);
    expect(t.store.state.meeting_ratings[0]).toMatchObject({ stars: 5, is_member: false });
    const m = await t.as(4).memberRateMeeting(CODE, { stars: 4, enjoyed: null, improve: "Start on time", comeAgain: null, name: null });
    expect(await t.as(4).memberRateMeeting(CODE, { stars: 2, enjoyed: null, improve: null, comeAgain: null, name: null })).toBe(m);
    expect(t.store.state.meeting_ratings).toHaveLength(2);
    expect(await reason(t.as(8).memberRateMeeting(CODE, { stars: 2, enjoyed: null, improve: null, comeAgain: null, name: null }))).toBe("no_linked_person");
  });
});

describe("members vote as themselves", () => {
  it("one ballot per person, whatever the device; a login with no person is refused", async () => {
    const t = setup();
    const { cand } = await openWithCandidates(t);
    await t.as(4).memberCastVote(CODE, "best_evaluator", cand("best_evaluator", "Evaluator Test"));
    await t.as(4).memberCastVote(CODE, "best_evaluator", cand("best_evaluator", "Evaluator Test"));
    expect(await t.as(4).memberMyVotes(CODE)).toEqual([{ category: "best_evaluator", candidateId: cand("best_evaluator", "Evaluator Test") }]);
    expect(t.store.state.vote_ballots).toHaveLength(1);
    expect(await reason(t.as(8).memberCastVote(CODE, "best_evaluator", cand("best_evaluator", "Evaluator Test")))).toBe("no_linked_person");
    expect(await t.as(4).isLinkedMember()).toBe(true);
    expect(await t.as(8).isLinkedMember()).toBe(false);
  });
});

describe("the host doors", () => {
  it("only the meeting's TMOD or an admin", async () => {
    const t = setup();
    expect(await reason(t.as(4).memberMeetingRoom(106))).toBe("not_room_host");
    expect(await reason(t.tmod.memberMeetingRoom(999))).toBe("meeting_not_found");
    expect((await t.tmod.memberMeetingRoom(106)).roomCode).toBe(CODE);
    expect((await t.admin.memberMeetingRoom(106)).autoCloseAt).toBe("2026-12-13T09:00:00.000Z");
    expect((await t.tmod.memberMyRooms()).map((r) => r.meetingNumber)).toEqual([106]);
    expect((await t.admin.memberMyRooms()).map((r) => r.meetingNumber)).toEqual([106]); // #90 is more than 7 days ago
    expect(await t.as(4).memberMyRooms()).toEqual([]);
  });

  it("names change only before voting opens; duplicates are refused; filling again adds nothing", async () => {
    const t = setup();
    await t.tmod.fillCandidates(106);
    expect(await t.tmod.fillCandidates(106)).toBe(0);
    expect(await reason(t.tmod.addCandidate(106, "best_speaker", "  speaker   one test "))).toBe("duplicate_candidate");
    expect(await reason(t.tmod.addCandidate(106, "best_speaker", " "))).toBe("invalid_input:name");
    const id = await t.tmod.addCandidate(106, "best_role_player", "Ah Counter Guest Test");
    await t.tmod.renameCandidate(id, "Ah Counter Test");
    expect(await reason(t.tmod.renameCandidate(id, "Tmod Test"))).toBe("duplicate_candidate");
    await t.tmod.removeCandidate(id);
    expect(await reason(t.tmod.removeCandidate(id))).toBe("candidate_not_found");
    await t.tmod.setVoting(106, "open");
    expect(await reason(t.tmod.addCandidate(106, "best_speaker", "Late Test"))).toBe("voting_started");
    await t.tmod.setVoting(106, "closed");
    expect(await reason(t.tmod.fillCandidates(106))).toBe("voting_started");
  });

  it("opening needs the day, a candidate and less than 4 hours since the start; closing needs an open vote", async () => {
    const t = setup(new Date("2026-12-12T05:30:00.000Z"));
    expect(await reason(t.tmod.setVoting(106, "closed"))).toBe("voting_not_open");
    expect(await reason(t.tmod.setVoting(106, "open"))).toBe("too_early");
    t.setClock(NOW);
    expect(await reason(t.tmod.setVoting(106, "open"))).toBe("no_candidates");
    await t.tmod.fillCandidates(106);
    expect(await t.tmod.setVoting(106, "open")).toBe("open");
    expect(await t.tmod.setVoting(106, "closed")).toBe("closed");
    expect(await reason(t.tmod.setVoting(106, "open"))).toBe("voting_closed");
    expect(await reason(t.admin.setVoting(106, "open"))).toBe("voting_closed");
    expect(await t.tmod.setVoting(106, "closed")).toBe("closed");
  });

  it("an auto-closed vote stays closed when the start time moves later: the close time is stored when it opens", async () => {
    const t = setup();
    await openWithCandidates(t);
    expect(t.store.state.meeting_rooms[0].voting_close_at).toBe("2026-12-13T09:00:00.000Z");
    t.setClock(new Date("2026-12-13T09:00:00.000Z"));
    expect(await reason(t.tmod.setVoting(106, "open"))).toBe("voting_auto_closed");
    t.store.state.meetings[0].starts_at = "2026-12-13T08:30:00.000Z";
    expect((await t.gate.publicMeetingRoom(CODE))!.votingStatus).toBe("closed");
    expect(await t.tmod.memberMeetingRoom(106)).toMatchObject({ votingStatus: "closed", autoCloseAt: "2026-12-13T09:00:00.000Z" });
    expect(await reason(t.tmod.setVoting(106, "open"))).toBe("voting_auto_closed");
  });

  it("winners are saved after the close, by the TMOD up to 7 days after, by an admin any time", async () => {
    const t = setup();
    const { cand } = await openWithCandidates(t);
    const c = cand("best_speaker", "Speaker One Test");
    expect(await reason(t.tmod.saveWinner(106, "best_speaker", c))).toBe("voting_not_closed");
    await t.tmod.setVoting(106, "closed");
    expect(await reason(t.tmod.saveWinner(106, "best_evaluator", c))).toBe("invalid_input:candidate_id");
    await t.tmod.saveWinner(106, "best_speaker", c);
    expect((await t.tmod.memberMeetingRoom(106)).winners).toEqual([{ category: "best_speaker", candidateName: "Speaker One Test", personId: pid(2) }]);
    await t.tmod.saveWinner(106, "best_speaker", null);
    expect((await t.tmod.memberMeetingRoom(106)).winners).toEqual([]);
    t.setClock(new Date("2026-12-21T05:30:00.000Z"));
    expect(await reason(t.tmod.saveWinner(106, "best_speaker", c))).toBe("room_closed");
    expect(await reason(t.admin.saveWinner(106, "best_speaker", c))).toBe("ok");
  });
});

describe("not in time on the results (meeting-day tools, pick A)", () => {
  it("tags a candidate whose timed row of the matching kind is Under or Over; nobody is removed", async () => {
    const t = setup();
    expect(await t.tmod.fillCandidates(106)).toBe(7);
    t.store.state.timer_entries.push({
      id: "00000000-0000-4000-8000-000000000901", meeting_id: MEETING, person_id: pid(2), source_key: null, name: "Speaker One Test", kind: "speech",
      green_seconds: 300, yellow_seconds: 360, red_seconds: 420, duration_seconds: 461, added_by_timer: true, created_at: NOW.toISOString(),
    });
    const results = await t.tmod.voteResults(106);
    expect(results.find((r) => r.name === "Speaker One Test")?.notInTime).toBe(true);
    expect(results.find((r) => r.name === "Guest Speaker Test")?.notInTime).toBe(false);
    expect(results).toHaveLength(7);
  });
});
