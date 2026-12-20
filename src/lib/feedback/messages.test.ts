import { describe, expect, it } from "vitest";
import { hostErrorMessage, ROOM_MESSAGES, roomErrorMessage } from "./messages";
import { RoomError, toRoomError, type RoomErrorReason } from "./types";

/** Every door error code maps to a short, clear message; raw database text never shows. */

describe("toRoomError", () => {
  it.each([
    [{ code: "PT403", message: "gate_rejected" }, "gate"],
    [{ code: "PT403", message: "gate_not_configured" }, "gate"],
    [{ code: "PT403", message: "members_only" }, "members_only"],
    [{ code: "PT403", message: "not_room_host" }, "not_room_host"],
    [{ code: "PT404", message: "room_not_found" }, "room_not_found"],
    [{ code: "PT404", message: "no_linked_person" }, "no_linked_person"],
    [{ code: "PT404", message: "meeting_not_found" }, "meeting_not_found"],
    [{ code: "PT404", message: "candidate_not_found" }, "candidate_not_found"],
    [{ code: "PT409", message: "voting_not_open" }, "voting_not_open"],
    [{ code: "PT409", message: "room_not_open" }, "room_not_open"],
    [{ code: "PT409", message: "voting_started" }, "voting_started"],
    [{ code: "PT409", message: "duplicate_candidate" }, "duplicate_candidate"],
    [{ code: "PT409", message: "voting_auto_closed" }, "voting_auto_closed"],
    [{ code: "PT409", message: "too_early" }, "too_early"],
    [{ code: "PT409", message: "no_candidates" }, "no_candidates"],
    [{ code: "PT409", message: "voting_not_closed" }, "voting_not_closed"],
    [{ code: "PT409", message: "room_closed" }, "room_closed"],
    [{ code: "PT429", message: "rate_limited" }, "rate_limited"],
    [{ code: "42501", message: "not_allowed" }, "signed_out"],
    [{ code: "PGRST301", message: "JWT expired" }, "signed_out"],
    [{ code: "XX000", message: "boom" }, "unavailable"],
    [null, "unavailable"],
  ] as const)("%o is %s", (error, reason) => {
    expect(toRoomError(error).reason).toBe(reason);
  });

  it("keeps the field of a PT400", () => {
    const e = toRoomError({ code: "PT400", message: "invalid_input", details: "went_well" });
    expect(e.reason).toBe("invalid_input");
    expect(e.detail).toBe("went_well");
  });
});

describe("messages", () => {
  const reasons: RoomErrorReason[] = [
    "gate", "invalid_input", "rate_limited", "signed_out", "no_linked_person", "room_not_found", "room_not_open", "voting_not_open",
    "members_only", "meeting_not_found", "not_room_host", "candidate_not_found", "voting_started", "duplicate_candidate",
    "voting_auto_closed", "too_early", "no_candidates", "voting_not_closed", "room_closed", "unavailable",
  ];

  it("has a short message for every reason, on the room and on the host screen, with no database words", () => {
    for (const r of reasons) {
      for (const m of [roomErrorMessage(new RoomError(r)), hostErrorMessage(new RoomError(r))]) {
        expect(m.length).toBeGreaterThan(5);
        expect(m.length).toBeLessThan(120);
        expect(m).not.toMatch(/PT\d|_/);
      }
    }
  });

  it("uses the spec's words", () => {
    expect(roomErrorMessage(new RoomError("room_not_found"))).toBe("This link is not active.");
    expect(roomErrorMessage(new RoomError("rate_limited"))).toBe("Please try again in a few minutes.");
    expect(ROOM_MESSAGES.membersOnly).toBe("Only members can vote at this meeting.");
    expect(ROOM_MESSAGES.votingSoon).toBe("Voting opens soon");
    expect(ROOM_MESSAGES.votingClosed).toBe("Voting is closed");
  });

  it("names the field to fix", () => {
    expect(roomErrorMessage(new RoomError("invalid_input", "went_well"))).toMatch(/500/);
    expect(roomErrorMessage(new RoomError("invalid_input", "feedback"))).toMatch(/what worked well/i);
    expect(roomErrorMessage(new RoomError("invalid_input", "stars"))).toMatch(/1 to 5/);
    expect(roomErrorMessage(new RoomError("invalid_input", "enjoyed"))).toMatch(/1000/);
    expect(hostErrorMessage(new RoomError("invalid_input", "name"))).toMatch(/100/);
  });

  it("anything that is not a RoomError is the plain try-again message", () => {
    expect(roomErrorMessage(new Error("x"))).toBe(ROOM_MESSAGES.unavailable);
    expect(hostErrorMessage("x")).toBe(ROOM_MESSAGES.unavailable);
  });
});
