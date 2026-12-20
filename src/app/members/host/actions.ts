"use server";

import { revalidatePath } from "next/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { hostErrorMessage, ROOM_MESSAGES } from "@/lib/feedback/messages";
import { roomSession } from "@/lib/feedback/runtime";
import { FEEDBACK_LIMITS, isRoomError, isVoteCategory, type RoomSessionDoors, type VoteResult, type VotingStatus } from "@/lib/feedback/types";

/**
 * The host screen (/members/host/<number>): the meeting's Toastmaster of the
 * Day or an admin runs the vote. The database decides who may (member_*
 * doors check the TMOD role or is_admin()); every action asks it again.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (fd: FormData, name: string) => {
  const v = fd.get(name);
  return typeof v === "string" ? v : "";
};

async function host(): Promise<RoomSessionDoors | string> {
  const s = await roomSession();
  if (s.state === "signed_in") return s.doors;
  return s.state === "signed_out" ? ROOM_MESSAGES.signedOut : ROOM_MESSAGES.unavailable;
}

/** Runs one door; a refusal is a plain message (the name field gets it too). */
async function run(number: number, step: (doors: RoomSessionDoors) => Promise<string>): Promise<AdminActionState> {
  if (!Number.isInteger(number) || number < 1) return failed(ROOM_MESSAGES.meetingNotFound);
  const doors = await host();
  if (typeof doors === "string") return failed(doors);
  try {
    const message = await step(doors);
    revalidatePath(`/members/host/${number}`);
    return done(message);
  } catch (e) {
    const message = hostErrorMessage(e);
    return isRoomError(e) && e.reason === "invalid_input" && e.detail === "name" ? failed(message, { name: message }) : failed(message);
  }
}

export async function fillCandidatesAction(number: number): Promise<AdminActionState> {
  return run(number, async (d) => {
    const n = await d.fillCandidates(number);
    return n === 0 ? "No new names. Everyone booked is already listed." : `Added ${n} ${n === 1 ? "name" : "names"} from the booked roles.`;
  });
}

export async function addCandidateAction(number: number, _prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const category = text(fd, "category");
  const name = text(fd, "name").replace(/\s+/g, " ").trim();
  if (!isVoteCategory(category)) return failed(ROOM_MESSAGES.chooseName);
  if (!name || [...name].length > FEEDBACK_LIMITS.name) return failed(ROOM_MESSAGES.candidateName, { name: ROOM_MESSAGES.candidateName });
  return run(number, async (d) => {
    await d.addCandidate(number, category, name);
    return `Added ${name}.`;
  });
}

export async function renameCandidateAction(number: number, _prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const id = text(fd, "candidate_id");
  const name = text(fd, "name").replace(/\s+/g, " ").trim();
  if (!UUID.test(id)) return failed(ROOM_MESSAGES.candidateNotFound);
  if (!name || [...name].length > FEEDBACK_LIMITS.name) return failed(ROOM_MESSAGES.candidateName, { name: ROOM_MESSAGES.candidateName });
  return run(number, async (d) => {
    await d.renameCandidate(id, name);
    return "Name saved.";
  });
}

export async function removeCandidateAction(number: number, _prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const id = text(fd, "candidate_id");
  if (!UUID.test(id)) return failed(ROOM_MESSAGES.candidateNotFound);
  return run(number, async (d) => {
    await d.removeCandidate(id);
    return "Name removed.";
  });
}

export async function setVotingAction(number: number, _prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const status = text(fd, "status");
  if (status !== "open" && status !== "closed") return failed(ROOM_MESSAGES.unavailable);
  return run(number, async (d) => ((await d.setVoting(number, status)) === "open" ? "Voting is open." : "Voting is closed."));
}

export async function saveWinnerAction(number: number, _prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const category = text(fd, "category");
  const id = text(fd, "candidate_id");
  if (!isVoteCategory(category) || (id !== "" && !UUID.test(id))) return failed(ROOM_MESSAGES.chooseName);
  return run(number, async (d) => {
    await d.saveWinner(number, category, id || null);
    return id ? "Winner saved." : "Winner cleared.";
  });
}

export type HostResults = { ok: true; votingStatus: VotingStatus; results: VoteResult[] } | { ok: false; message: string };

/** The live counts, read every 5 seconds while voting is open (never who voted for whom). */
export async function hostResultsAction(number: number): Promise<HostResults> {
  if (!Number.isInteger(number) || number < 1) return { ok: false, message: ROOM_MESSAGES.meetingNotFound };
  const doors = await host();
  if (typeof doors === "string") return { ok: false, message: doors };
  try {
    const [room, results] = await Promise.all([doors.memberMeetingRoom(number), doors.voteResults(number)]);
    return { ok: true, votingStatus: room.votingStatus, results };
  } catch (e) {
    return { ok: false, message: hostErrorMessage(e) };
  }
}
