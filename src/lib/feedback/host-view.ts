import { ROOM_MESSAGES } from "./messages";
import type { HostRoom, VotingStatus } from "./types";

/**
 * What the host screen offers for the vote. Voting goes not_open -> open ->
 * closed and never back, and one action is primary at a time: Open voting
 * before it opens, Close voting while it is open, then Save winner. A vote
 * that was open and has no close time recorded closed by itself (4 hours
 * after the start).
 */
export type HostVotingView = {
  button: "open" | "close" | null;
  primary: "open" | "close" | "save_winner";
  note: string | null;
};

export function hostVotingView(status: VotingStatus, room: Pick<HostRoom, "votingOpenedAt" | "votingClosedAt">): HostVotingView {
  if (status === "not_open") return { button: "open", primary: "open", note: null };
  if (status === "open") return { button: "close", primary: "close", note: null };
  const byItself = room.votingOpenedAt !== null && room.votingClosedAt === null;
  return { button: null, primary: "save_winner", note: byItself ? ROOM_MESSAGES.closedByItself : null };
}
