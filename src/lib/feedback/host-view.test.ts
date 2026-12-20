import { describe, expect, it } from "vitest";
import { hostVotingView } from "./host-view";
import { ROOM_MESSAGES } from "./messages";

/**
 * The host screen shows one primary action at a time, and voting only goes
 * not_open -> open -> closed: Open voting before it opens, Close voting
 * while it is open, then Save winner; never "Open voting again".
 */

const room = { votingOpenedAt: null, votingClosedAt: null };

describe("hostVotingView", () => {
  it("before voting opens: Open voting is the primary action", () => {
    expect(hostVotingView("not_open", room)).toEqual({ button: "open", primary: "open", note: null });
  });

  it("while open: Close voting is the primary action", () => {
    expect(hostVotingView("open", { votingOpenedAt: "2026-12-13T05:10:00.000Z", votingClosedAt: null })).toEqual({ button: "close", primary: "close", note: null });
  });

  it("once closed by the host: no voting button, Save winner is the primary action", () => {
    expect(hostVotingView("closed", { votingOpenedAt: "2026-12-13T05:10:00.000Z", votingClosedAt: "2026-12-13T06:00:00.000Z" })).toEqual({ button: null, primary: "save_winner", note: null });
  });

  it("closed by itself 4 hours after the start: says so", () => {
    expect(hostVotingView("closed", { votingOpenedAt: "2026-12-13T05:10:00.000Z", votingClosedAt: null })).toEqual({ button: null, primary: "save_winner", note: ROOM_MESSAGES.closedByItself });
    expect(ROOM_MESSAGES.closedByItself).toBe("Voting closed by itself 4 hours after the start.");
  });
});
