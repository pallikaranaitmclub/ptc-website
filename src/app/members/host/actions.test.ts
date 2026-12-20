import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import { FakeStore } from "@/lib/forms/backend/fake";
import { FakeRoomSession } from "@/lib/feedback/fake";
import { ROOM_MESSAGES } from "@/lib/feedback/messages";

/** The host screen's Server Actions: the TMOD or an admin runs the vote; anyone else is refused in plain words. Invented names. */

const runtime = vi.hoisted(() => ({ roomSession: vi.fn<() => Promise<unknown>>() }));
vi.mock("@/lib/feedback/runtime", () => runtime);
const cache = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
vi.mock("next/cache", () => cache);

import { addCandidateAction, fillCandidatesAction, hostResultsAction, removeCandidateAction, renameCandidateAction, saveWinnerAction, setVotingAction } from "./actions";

const MEETING = "00000000-0000-4000-8000-000000000106";
const TMOD = "00000000-0000-4000-8000-000000000201";
const OTHER = "00000000-0000-4000-8000-000000000202";
let clock = new Date("2026-12-13T05:30:00.000Z");
const form = (v: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, val] of Object.entries(v)) fd.set(k, val);
  return fd;
};

function world(login = TMOD) {
  clock = new Date("2026-12-13T05:30:00.000Z");
  const store = new FakeStore(null, {
    meetings: [{ id: MEETING, number: 106, title: "Meeting #106", theme: null, starts_at: "2026-12-13T05:00:00.000Z", ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: null, role_booking: "site" }],
    people: [
      { id: "00000000-0000-4000-8000-000000000101", full_name: "Host Tmod Test", bio: null, photo_path: null, phone: null, email: null, consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, auth_user_id: TMOD },
      { id: "00000000-0000-4000-8000-000000000102", full_name: "Host Speaker Test", bio: null, photo_path: null, phone: null, email: null, consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, auth_user_id: OTHER },
    ],
    meeting_rooms: [{ meeting_id: MEETING, code: "0123456789abcdef", voting_status: "not_open", voting_opened_at: null, voting_closed_at: null }],
    meeting_role_slots: [
      { id: "00000000-0000-4000-8000-000000000301", meeting_id: MEETING, role_name: "Toastmaster of the Day", person_id: "00000000-0000-4000-8000-000000000101", guest_name: null },
      { id: "00000000-0000-4000-8000-000000000302", meeting_id: MEETING, role_name: "Prepared Speaker 1", person_id: "00000000-0000-4000-8000-000000000102", guest_name: null },
    ],
  });
  runtime.roomSession.mockResolvedValue({ state: "signed_in", userId: login, doors: new FakeRoomSession(store, login, () => clock) });
  return store;
}

beforeEach(() => vi.clearAllMocks());

describe("host actions", () => {
  it("fills from roles, adds, renames and removes names, refreshing the host page", async () => {
    const store = world();
    expect(await fillCandidatesAction(106)).toMatchObject({ status: "ok", message: "Added 2 names from the booked roles." });
    expect(await fillCandidatesAction(106)).toMatchObject({ status: "ok", message: "No new names. Everyone booked is already listed." });
    expect(await addCandidateAction(106, IDLE, form({ category: "best_table_topics", name: "Topics Guest Test" }))).toMatchObject({ status: "ok" });
    expect(await addCandidateAction(106, IDLE, form({ category: "best_table_topics", name: "topics guest test" }))).toMatchObject({ status: "error", message: ROOM_MESSAGES.duplicate });
    expect(await addCandidateAction(106, IDLE, form({ category: "nope", name: "X" }))).toMatchObject({ status: "error", message: ROOM_MESSAGES.chooseName });
    expect(await addCandidateAction(106, IDLE, form({ category: "best_table_topics", name: "  " }))).toMatchObject({ status: "error", fieldErrors: { name: ROOM_MESSAGES.candidateName } });
    const id = store.state.vote_candidates.find((c) => c.name === "Topics Guest Test")!.id;
    expect(await renameCandidateAction(106, IDLE, form({ candidate_id: id, name: "Topics Speaker Test" }))).toMatchObject({ status: "ok" });
    expect(await removeCandidateAction(106, IDLE, form({ candidate_id: id }))).toMatchObject({ status: "ok" });
    expect(await removeCandidateAction(106, IDLE, form({ candidate_id: "bad" }))).toMatchObject({ status: "error", message: ROOM_MESSAGES.candidateNotFound });
    expect(cache.revalidatePath).toHaveBeenCalledWith("/members/host/106");
  });

  it("opens, reads results, closes and saves the winner", async () => {
    const store = world();
    expect(await setVotingAction(106, IDLE, form({ status: "open" }))).toMatchObject({ status: "error", message: ROOM_MESSAGES.noCandidates });
    await fillCandidatesAction(106);
    expect(await setVotingAction(106, IDLE, form({ status: "open" }))).toMatchObject({ status: "ok", message: "Voting is open." });
    const r = await hostResultsAction(106);
    expect(r).toMatchObject({ ok: true, votingStatus: "open" });
    expect(r.ok && r.results.map((x) => x.votes)).toEqual([0, 0]);
    const speaker = store.state.vote_candidates.find((c) => c.category === "best_speaker")!.id;
    expect(await saveWinnerAction(106, IDLE, form({ category: "best_speaker", candidate_id: speaker }))).toMatchObject({ status: "error", message: ROOM_MESSAGES.notClosed });
    expect(await setVotingAction(106, IDLE, form({ status: "closed" }))).toMatchObject({ status: "ok", message: "Voting is closed." });
    expect(await saveWinnerAction(106, IDLE, form({ category: "best_speaker", candidate_id: speaker }))).toMatchObject({ status: "ok", message: "Winner saved." });
    expect(store.state.vote_winners).toHaveLength(1);
    expect(await saveWinnerAction(106, IDLE, form({ category: "best_speaker", candidate_id: "" }))).toMatchObject({ status: "ok", message: "Winner cleared." });
    expect(await setVotingAction(106, IDLE, form({ status: "maybe" }))).toMatchObject({ status: "error" });
    // Closed is closed for good: no opening again.
    expect(await setVotingAction(106, IDLE, form({ status: "open" }))).toMatchObject({ status: "error", message: "Voting has closed and cannot open again." });
  });

  it("someone who is not the TMOD or an admin is refused, and a signed-out visitor is asked to sign in", async () => {
    world(OTHER);
    expect(await fillCandidatesAction(106)).toMatchObject({ status: "error", message: ROOM_MESSAGES.notHost });
    expect(await hostResultsAction(106)).toEqual({ ok: false, message: ROOM_MESSAGES.notHost });
    runtime.roomSession.mockResolvedValue({ state: "signed_out" });
    expect(await setVotingAction(106, IDLE, form({ status: "open" }))).toMatchObject({ status: "error", message: ROOM_MESSAGES.signedOut });
    expect(cache.revalidatePath).not.toHaveBeenCalled();
  });
});
