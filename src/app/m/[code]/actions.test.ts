import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeStore } from "@/lib/forms/backend/fake";
import { TURNSTILE_FIELD } from "@/lib/forms/fields";
import { FakeRoomGate, FakeRoomSession } from "@/lib/feedback/fake";
import { ROOM_MESSAGES } from "@/lib/feedback/messages";
import type { RoomDeps } from "@/lib/feedback/room-pipeline";

/** The /m/<code> Server Actions: a bad code never reaches the doors; each form runs its pipeline with this request's deps. */

const runtime = vi.hoisted(() => ({ roomDeps: vi.fn<(code: string) => Promise<RoomDeps>>() }));
vi.mock("@/lib/feedback/runtime", () => runtime);

import { rateAction, slipAction, voteAction } from "./actions";

const CODE = "0123456789abcdef";
const MEETING = "00000000-0000-4000-8000-000000000106";
const NOW = () => new Date("2026-12-13T05:30:00.000Z");
const form = (v: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, val] of Object.entries(v)) fd.set(k, val);
  return fd;
};

function world(member = false) {
  const store = new FakeStore(null, {
    meetings: [{ id: MEETING, number: 106, title: "Meeting #106", theme: null, starts_at: "2026-12-13T05:00:00.000Z", ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: null, role_booking: "site" }],
    people: [{ id: "00000000-0000-4000-8000-000000000101", full_name: "Action Member Test", bio: null, photo_path: null, phone: null, email: null, consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, auth_user_id: "u1" }],
    admin_users: [{ user_id: "admin", added_by: null, created_at: "2026-01-01T00:00:00.000Z" }],
    meeting_rooms: [{ meeting_id: MEETING, code: CODE, voting_status: "not_open", voting_opened_at: null, voting_closed_at: null }],
  });
  const cookies: string[] = [];
  const deps: RoomDeps = {
    gate: { ok: true, gateSecret: "g", ipHashSalt: "s", verifyTurnstile: async (t) => t === "human", doors: new FakeRoomGate(store, "g", NOW) },
    member: member ? new FakeRoomSession(store, "u1", NOW) : null,
    ip: "203.0.113.9",
    ballot: { current: () => cookies.at(-1) ?? null, issue: () => (cookies.push("c".repeat(43)), cookies.at(-1)!) },
    log: () => {},
  };
  runtime.roomDeps.mockResolvedValue(deps);
  return { store, cookies, admin: new FakeRoomSession(store, "admin", NOW) };
}

beforeEach(() => vi.clearAllMocks());

describe("room actions", () => {
  it("a malformed code is not active and never reads the request", async () => {
    world();
    expect(await voteAction("NOPE", { status: "idle", message: "", fieldErrors: {}, myVotes: [] }, form({}))).toMatchObject({ status: "error", message: ROOM_MESSAGES.notActive });
    expect(await slipAction("x", { status: "idle", message: "", fieldErrors: {} }, form({}))).toMatchObject({ message: ROOM_MESSAGES.notActive });
    expect(await rateAction("x", { status: "idle", message: "", fieldErrors: {} }, form({}))).toMatchObject({ message: ROOM_MESSAGES.notActive });
    expect(runtime.roomDeps).not.toHaveBeenCalled();
  });

  it("a guest's first rating makes the ballot cookie after Turnstile", async () => {
    const w = world();
    expect(await rateAction(CODE, { status: "idle", message: "", fieldErrors: {} }, form({ stars: "5", [TURNSTILE_FIELD]: "human" }))).toMatchObject({ status: "ok", verified: true });
    expect(w.cookies).toHaveLength(1);
    expect(runtime.roomDeps).toHaveBeenCalledWith(CODE);
  });

  it("a member votes through the member door", async () => {
    const w = world(true);
    await w.admin.addCandidate(106, "best_role_player", "Timer Test");
    await w.admin.setVoting(106, "open");
    const id = w.store.state.vote_candidates[0].id;
    expect(await voteAction(CODE, { status: "idle", message: "", fieldErrors: {}, myVotes: [] }, form({ choice: `best_role_player:${id}` }))).toMatchObject({ status: "ok", myVotes: [{ category: "best_role_player", candidateId: id }] });
    expect(w.cookies).toHaveLength(0);
    expect(w.store.state.vote_ballots[0].person_id).toBe("00000000-0000-4000-8000-000000000101");
  });

  it("a slip with nothing written says what to fix", async () => {
    world(true);
    expect(await slipAction(CODE, { status: "idle", message: "", fieldErrors: {} }, form({ candidate_id: "00000000-0000-4000-8000-000000000999" }))).toMatchObject({ status: "error", fieldErrors: { went_well: ROOM_MESSAGES.writeSomething } });
  });
});
