import { describe, expect, it, vi } from "vitest";
import { FakeStore } from "@/lib/forms/backend/fake";
import { HONEYPOT_FIELD, TURNSTILE_FIELD } from "@/lib/forms/fields";
import { FakeRoomGate, FakeRoomSession } from "./fake";
import { ROOM_MESSAGES } from "./messages";
import { BALLOT_COOKIE, ballotJar, ballotKey, signBallot } from "./ballot";
import { castVote, rateMeeting, submitSlip, type RoomDeps } from "./room-pipeline";

/**
 * The /m/<code> Server Actions' steps, on the fake doors: a member votes as
 * themselves; a guest through the gate with a ballot token from a cookie.
 * Turnstile is asked only when that cookie is first made. Invented names only.
 */

const SECRET = "test-gate";
const CODE = "0123456789abcdef";
const MEETING = "00000000-0000-4000-8000-000000000106";
const NOW = new Date("2026-12-13T05:30:00.000Z");
const MEMBER_LOGIN = "00000000-0000-4000-8000-000000000201";
const TMOD_LOGIN = "00000000-0000-4000-8000-000000000202";

function world() {
  const fake = new FakeStore(null, {
    meetings: [{ id: MEETING, number: 106, title: "Meeting #106", theme: null, starts_at: "2026-12-13T05:00:00.000Z", ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: null, role_booking: "site" }],
    people: [
      { id: "00000000-0000-4000-8000-000000000101", full_name: "Speaker Pipeline Test", bio: null, photo_path: null, phone: null, email: null, consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, auth_user_id: MEMBER_LOGIN },
      { id: "00000000-0000-4000-8000-000000000102", full_name: "Tmod Pipeline Test", bio: null, photo_path: null, phone: null, email: null, consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, auth_user_id: TMOD_LOGIN },
    ],
    meeting_rooms: [{ meeting_id: MEETING, code: CODE, voting_status: "not_open", voting_opened_at: null, voting_closed_at: null }],
    meeting_role_slots: [
      { id: "00000000-0000-4000-8000-000000000301", meeting_id: MEETING, role_name: "Toastmaster of the Day", person_id: "00000000-0000-4000-8000-000000000102", guest_name: null },
      { id: "00000000-0000-4000-8000-000000000302", meeting_id: MEETING, role_name: "Prepared Speaker 1", person_id: "00000000-0000-4000-8000-000000000101", guest_name: null },
      { id: "00000000-0000-4000-8000-000000000303", meeting_id: MEETING, role_name: "Prepared Speaker 2", person_id: null, guest_name: "Guest Speaker Test" },
    ],
  });
  const now = () => NOW;
  const doors = new FakeRoomGate(fake, SECRET, now);
  const tmod = new FakeRoomSession(fake, TMOD_LOGIN, now);
  const verifyTurnstile = vi.fn(async (token: string) => token === "human");
  const log = vi.fn();
  // The browser's cookie jar, read through the real signed ballot jar.
  const cookies = new Map<string, string>();
  const issued: string[] = [];
  const store = {
    get: (n: string) => (cookies.has(n) ? { value: cookies.get(n)! } : undefined),
    set: (n: string, v: string) => {
      cookies.set(n, v);
      issued.push(v);
    },
  };
  const deps = (over: Partial<RoomDeps> = {}, code = CODE): RoomDeps => ({
    gate: { ok: true, gateSecret: SECRET, ipHashSalt: "salt", verifyTurnstile, doors },
    member: null,
    ip: "203.0.113.7",
    ballot: ballotJar(code, store, ballotKey(SECRET), false),
    log,
    ...over,
  });
  const open = async () => {
    await tmod.fillCandidates(106);
    await tmod.setVoting(106, "open");
    const room = (await doors.publicMeetingRoom(CODE))!;
    return (name: string) => room.candidates.find((c) => c.name === name)!.candidateId;
  };
  const setCookie = (v: string | null) => (v === null ? cookies.delete(BALLOT_COOKIE) : cookies.set(BALLOT_COOKIE, v));
  /** A cookie the server signed earlier for this room. */
  const signed = (code = CODE) => signBallot(ballotKey(SECRET), code);
  return { store: fake, doors, tmod, deps, verifyTurnstile, log, issued, open, member: new FakeRoomSession(fake, MEMBER_LOGIN, now), setCookie, signed };
}


describe("a guest votes", () => {
  it("the first vote needs Turnstile and makes the ballot cookie; later votes and changes do not ask again", async () => {
    const w = world();
    const cand = await w.open();
    const vote = (name: string, extra: Record<string, string> = {}) => castVote(CODE, { choice: `best_speaker:${cand(name)}`, ...extra }, w.deps());
    expect(await vote("Speaker Pipeline Test")).toMatchObject({ status: "error", message: ROOM_MESSAGES.turnstile });
    expect(w.issued).toHaveLength(0);
    const first = await vote("Speaker Pipeline Test", { [TURNSTILE_FIELD]: "human" });
    expect(first).toMatchObject({ status: "ok", verified: true, myVotes: [{ category: "best_speaker", candidateId: cand("Speaker Pipeline Test") }] });
    expect(w.issued).toHaveLength(1);
    expect(w.verifyTurnstile).toHaveBeenCalledTimes(2);
    const changed = await vote("Guest Speaker Test");
    expect(changed).toMatchObject({ status: "ok", myVotes: [{ category: "best_speaker", candidateId: cand("Guest Speaker Test") }] });
    expect(w.verifyTurnstile).toHaveBeenCalledTimes(2);
    expect(w.issued).toHaveLength(1);
    expect(w.store.state.vote_ballots).toHaveLength(1);
  });

  it("a malformed cookie counts as none", async () => {
    const w = world();
    const cand = await w.open();
    w.setCookie("bad");
    expect(await castVote(CODE, { choice: `best_speaker:${cand("Guest Speaker Test")}` }, w.deps())).toMatchObject({ message: ROOM_MESSAGES.turnstile });
  });

  it("a made-up, well-formed cookie still needs Turnstile (the cookie must be signed by the server)", async () => {
    const w = world();
    const cand = await w.open();
    const choice = `best_speaker:${cand("Guest Speaker Test")}`;
    for (const forged of ["A".repeat(43), "x".repeat(65), w.signed().slice(0, 64) + "_"]) {
      w.setCookie(forged);
      expect(await castVote(CODE, { choice }, w.deps())).toMatchObject({ status: "error", message: ROOM_MESSAGES.turnstile });
      expect(await submitSlip(CODE, { target_id: (await w.doors.publicMeetingRoom(CODE))!.slipTargets[0].targetId, went_well: "Hi" }, w.deps())).toMatchObject({ message: ROOM_MESSAGES.turnstile });
      expect(await rateMeeting(CODE, { stars: "4" }, w.deps())).toMatchObject({ message: ROOM_MESSAGES.turnstile });
    }
    expect(w.store.state.votes).toHaveLength(0);
    expect(w.store.state.meeting_ratings).toHaveLength(0);
    expect(w.verifyTurnstile).toHaveBeenCalledTimes(9);
  });

  it("a cookie signed for another room still needs Turnstile here", async () => {
    const w = world();
    const cand = await w.open();
    w.setCookie(w.signed("fedcba9876543210"));
    expect(await castVote(CODE, { choice: `best_speaker:${cand("Guest Speaker Test")}` }, w.deps())).toMatchObject({ status: "error", message: ROOM_MESSAGES.turnstile });
    w.setCookie(w.signed());
    expect(await castVote(CODE, { choice: `best_speaker:${cand("Guest Speaker Test")}` }, w.deps())).toMatchObject({ status: "ok" });
    expect(await castVote(CODE, { choice: `best_speaker:${cand("Guest Speaker Test")}` }, w.deps({}, "fedcba9876543210"))).toMatchObject({ status: "error", message: ROOM_MESSAGES.turnstile });
  });

  it("the honeypot looks like success and saves nothing", async () => {
    const w = world();
    const cand = await w.open();
    const r = await castVote(CODE, { choice: `best_speaker:${cand("Guest Speaker Test")}`, [TURNSTILE_FIELD]: "human", [HONEYPOT_FIELD]: "bot" }, w.deps());
    expect(r.status).toBe("ok");
    expect(w.store.state.votes).toHaveLength(0);
  });

  it("refuses without a trusted IP or a configured gate, before any door", async () => {
    const w = world();
    const cand = await w.open();
    const raw = { choice: `best_speaker:${cand("Guest Speaker Test")}`, [TURNSTILE_FIELD]: "human" };
    expect(await castVote(CODE, raw, w.deps({ ip: null }))).toMatchObject({ status: "error", message: ROOM_MESSAGES.unavailable });
    expect(await castVote(CODE, raw, w.deps({ gate: { ok: false } }))).toMatchObject({ status: "error", message: ROOM_MESSAGES.unavailable });
    expect(w.store.state.votes).toHaveLength(0);
  });

  it("a bad choice never reaches the door", async () => {
    const w = world();
    await w.open();
    w.setCookie(w.signed());
    expect(await castVote(CODE, { choice: "best_speaker:not-a-uuid" }, w.deps())).toMatchObject({ status: "error", message: ROOM_MESSAGES.chooseName });
    expect(await castVote(CODE, { choice: "nope" }, w.deps())).toMatchObject({ status: "error" });
  });

  it("maps door refusals: voting closed, members only (with the sign-in link), not active, rate limit", async () => {
    const w = world();
    w.setCookie(w.signed());
    const anyId = "00000000-0000-4000-8000-00000000ffff";
    expect(await castVote(CODE, { choice: `best_speaker:${anyId}` }, w.deps())).toMatchObject({ status: "error", message: ROOM_MESSAGES.votingNotOpen });
    expect(await castVote("0000000000000000", { choice: `best_speaker:${anyId}` }, w.deps())).toMatchObject({ message: ROOM_MESSAGES.notActive });
    const cand = await w.open();
    w.store.state.site_settings.push({ key: "vote.members_only", value: true, is_public: false });
    expect(await castVote(CODE, { choice: `best_speaker:${cand("Guest Speaker Test")}` }, w.deps())).toMatchObject({ status: "error", message: ROOM_MESSAGES.membersOnly, signIn: true });
    w.store.state.site_settings.pop();
    for (let i = 0; i < 60; i++) w.store.state.form_rate_limits.push({ form: "vote_ballot", ip_hash: (await import("@/lib/forms/ip")).hashIp("203.0.113.7", "salt"), created_at: NOW.toISOString() });
    w.setCookie(w.signed());
    expect(await castVote(CODE, { choice: `best_speaker:${cand("Guest Speaker Test")}` }, w.deps())).toMatchObject({ message: ROOM_MESSAGES.rateLimited });
  });
});

describe("a member votes", () => {
  it("as themselves, with no Turnstile and no cookie", async () => {
    const w = world();
    const cand = await w.open();
    const r = await castVote(CODE, { choice: `best_speaker:${cand("Guest Speaker Test")}` }, w.deps({ member: w.member }));
    expect(r).toMatchObject({ status: "ok", myVotes: [{ category: "best_speaker", candidateId: cand("Guest Speaker Test") }] });
    expect(w.verifyTurnstile).not.toHaveBeenCalled();
    expect(w.issued).toHaveLength(0);
    expect(w.store.state.vote_ballots[0].person_id).toBe("00000000-0000-4000-8000-000000000101");
  });
});

describe("feedback slips", () => {
  it("a guest's first slip needs Turnstile; text is checked; it goes to the speaker", async () => {
    const w = world();
    await w.tmod.fillCandidates(106);
    const speaker = (await w.doors.publicMeetingRoom(CODE))!.slipTargets[0].targetId;
    expect(await submitSlip(CODE, { target_id: speaker, went_well: "Good pace" }, w.deps())).toMatchObject({ message: ROOM_MESSAGES.turnstile });
    expect(await submitSlip(CODE, { target_id: speaker, went_well: " ", try_next: "", [TURNSTILE_FIELD]: "human" }, w.deps())).toMatchObject({ status: "error", fieldErrors: { went_well: ROOM_MESSAGES.writeSomething } });
    expect(await submitSlip(CODE, { target_id: speaker, went_well: "x".repeat(501), [TURNSTILE_FIELD]: "human" }, w.deps())).toMatchObject({ status: "error", fieldErrors: { went_well: ROOM_MESSAGES.slipTooLong } });
    expect(await submitSlip(CODE, { target_id: "", went_well: "Good", [TURNSTILE_FIELD]: "human" }, w.deps())).toMatchObject({ status: "error", fieldErrors: { target_id: ROOM_MESSAGES.chooseSpeaker } });
    expect(await submitSlip(CODE, { target_id: "", went_well: "x".repeat(501), [TURNSTILE_FIELD]: "human" }, w.deps())).toMatchObject({
      status: "error",
      message: "Please fix the boxes marked below.",
      fieldErrors: { target_id: ROOM_MESSAGES.chooseSpeaker, went_well: ROOM_MESSAGES.slipTooLong },
    });
    const ok = await submitSlip(CODE, { target_id: speaker, went_well: "Good pace", writer_name: "", [TURNSTILE_FIELD]: "human" }, w.deps());
    expect(w.issued).toHaveLength(1); // the cookie is made only once a slip passes every check
    expect(ok).toMatchObject({ status: "ok", message: ROOM_MESSAGES.slipSent, verified: true });
    expect(w.store.state.feedback_slips).toHaveLength(1);
    expect(w.store.state.feedback_slips[0].writer_name).toBeNull();
  });

  it("a member's slip goes through the member door", async () => {
    const w = world();
    await w.tmod.fillCandidates(106);
    const speaker = (await w.doors.publicMeetingRoom(CODE))!.slipTargets[0].targetId;
    expect(await submitSlip(CODE, { target_id: speaker, try_next: "Pause more", writer_name: "A Member" }, w.deps({ member: w.member }))).toMatchObject({ status: "ok" });
    expect(w.verifyTurnstile).not.toHaveBeenCalled();
  });
});

describe("rating the meeting", () => {
  it("a guest rates with stars, and rating again updates it with the same cookie", async () => {
    const w = world();
    expect(await rateMeeting(CODE, { stars: "4", [TURNSTILE_FIELD]: "human" }, w.deps())).toMatchObject({ status: "ok", message: ROOM_MESSAGES.rated });
    expect(await rateMeeting(CODE, { stars: "5", come_again: "maybe", enjoyed: "Table Topics" }, w.deps())).toMatchObject({ status: "ok" });
    expect(w.store.state.meeting_ratings).toHaveLength(1);
    expect(w.store.state.meeting_ratings[0]).toMatchObject({ stars: 5, come_again: "maybe", enjoyed: "Table Topics", is_member: false });
    expect(w.issued).toHaveLength(1);
  });

  it("stars are required, 1 to 5; come again is yes, maybe or no; a member's come-again is not asked", async () => {
    const w = world();
    w.setCookie(w.signed());
    expect(await rateMeeting(CODE, {}, w.deps())).toMatchObject({ status: "error", fieldErrors: { stars: ROOM_MESSAGES.chooseStars } });
    expect(await rateMeeting(CODE, { stars: "9" }, w.deps())).toMatchObject({ fieldErrors: { stars: ROOM_MESSAGES.chooseStars } });
    expect(await rateMeeting(CODE, { stars: "3", come_again: "often" }, w.deps())).toMatchObject({ fieldErrors: { come_again: ROOM_MESSAGES.chooseComeAgain } });
    expect(await rateMeeting(CODE, { stars: "3", come_again: "yes" }, w.deps({ member: w.member }))).toMatchObject({ status: "ok" });
    expect(w.store.state.meeting_ratings[0]).toMatchObject({ is_member: true, come_again: null });
  });

  it("before the meeting day, says when feedback opens", async () => {
    const w = world();
    w.store.state.meetings[0].starts_at = "2026-12-20T05:00:00.000Z";
    w.setCookie(w.signed());
    expect(await rateMeeting(CODE, { stars: "3" }, w.deps())).toMatchObject({ status: "error", message: ROOM_MESSAGES.feedbackClosed });
  });
});
