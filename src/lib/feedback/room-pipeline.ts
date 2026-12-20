import { HONEYPOT_FIELD, TURNSTILE_FIELD } from "@/lib/forms/fields";
import { hashIp } from "@/lib/forms/ip";
import type { FormLogger } from "@/lib/forms/log";
import type { TurnstileVerifier } from "@/lib/forms/turnstile";
import { ROOM_MESSAGES, roomErrorMessage } from "./messages";
import { COME_AGAIN, FEEDBACK_LIMITS, isRoomError, isVoteCategory, type ComeAgain, type MyVote, type RoomGateDoors, type RoomSessionDoors } from "./types";

/**
 * The steps behind the three forms of /m/<code>, with every dependency passed
 * in so tests can swap them. A signed-in member writes through their own
 * member doors (no Turnstile, no cookie). A guest writes through the server
 * with the forms gate secret: Turnstile unless the guest has a ballot cookie
 * the server signed for this room (ballot.ts; so their first vote, slip or
 * rating here, or any request with a made-up cookie), then the
 * honeypot, the input checks, the IP hash, and the door, which applies the
 * hourly rate limit (CONSTITUTION 2: Turnstile, honeypot, rate limit, save).
 */

type Raw = Record<string, string | undefined>;

export type RoomDeps = {
  gate:
    | { ok: true; gateSecret: string; ipHashSalt: string; verifyTurnstile: TurnstileVerifier; doors: RoomGateDoors }
    | { ok: false };
  /** The signed-in member's doors, or null for a guest. */
  member: RoomSessionDoors | null;
  /** The trusted visitor IP; null means none was found and a guest write is refused. */
  ip: string | null;
  ballot: {
    /** The token in this room's cookie, only when the server signed it for this room (ballotJar). */
    current(): string | null;
    /** Makes a new signed token and sets the cookie. */
    issue(): string;
  };
  log: FormLogger;
};

type Base = { status: "idle" | "ok" | "error"; message: string; fieldErrors: Record<string, string>; verified?: boolean };
export type VoteState = Base & { myVotes: MyVote[]; signIn?: boolean };
export type SlipState = Base;
export type RateState = Base;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const len = (v: string) => [...v].length;
const text = (v: string | undefined) => {
  const t = (v ?? "").replace(/\r\n?/g, "\n").trim();
  return t === "" ? null : t;
};
const oneLine = (v: string | undefined) => text(v)?.replace(/\s+/g, " ") ?? null;

const fail = (message: string, fieldErrors: Record<string, string> = {}): Base => ({ status: "error", message, fieldErrors });

/** For a guest: the gate, the IP, Turnstile when the cookie is new, the honeypot; then the ballot token. */
type GuestPass = { pass: true; token: string; ipHash: string; gate: Extract<RoomDeps["gate"], { ok: true }>; verified: boolean } | { pass: false; result: Base } | { pass: "honeypot"; verified: boolean };

async function guestPass(form: string, raw: Raw, deps: RoomDeps, checkInputs: () => Base | null): Promise<GuestPass> {
  const { gate, ip, log } = deps;
  if (!gate.ok) {
    log("error", "form_unavailable", { form });
    return { pass: false, result: fail(ROOM_MESSAGES.unavailable) };
  }
  if (!ip) {
    log("error", "client_ip_missing", { form });
    return { pass: false, result: fail(ROOM_MESSAGES.unavailable) };
  }
  const existing = deps.ballot.current();
  if (existing === null) {
    let human = false;
    try {
      human = await gate.verifyTurnstile(raw[TURNSTILE_FIELD] ?? "", ip, "room");
    } catch {
      log("warn", "turnstile_unreachable", { form });
    }
    if (!human) {
      log("info", "turnstile_failed", { form });
      return { pass: false, result: fail(ROOM_MESSAGES.turnstile) };
    }
  }
  if ((raw[HONEYPOT_FIELD] ?? "").trim() !== "") {
    log("info", "honeypot", { form });
    return { pass: "honeypot", verified: true };
  }
  const bad = checkInputs();
  if (bad) return { pass: false, result: bad };
  const token = existing ?? deps.ballot.issue();
  return { pass: true, token, ipHash: hashIp(ip, gate.ipHashSalt), gate, verified: true };
}

function doorFailure(form: string, error: unknown, deps: RoomDeps, field: (detail: string | null) => string | null): Base {
  if (isRoomError(error)) {
    deps.log(["invalid_input", "rate_limited", "voting_not_open", "room_not_open", "room_not_found", "members_only"].includes(error.reason) ? "info" : "error", "door_refused", {
      form,
      reason: error.reason,
      detail: error.detail ?? undefined,
    });
    const message = roomErrorMessage(error);
    const f = error.reason === "invalid_input" ? field(error.detail) : null;
    return f ? fail(message, { [f]: message }) : fail(message);
  }
  deps.log("error", "door_failed", { form });
  return fail(ROOM_MESSAGES.unavailable);
}

// Voting ---------------------------------------------------------------------------------

/** One tap on a name: `choice` is "<category>:<candidate id>". */
export async function castVote(code: string, raw: Raw, deps: RoomDeps): Promise<VoteState> {
  const form = "room_vote";
  const [category, candidateId] = (raw.choice ?? "").split(":");
  const checkInputs = () => (isVoteCategory(category) && UUID.test(candidateId ?? "") ? null : fail(ROOM_MESSAGES.chooseName));
  const withVotes = async (state: Base, read: () => Promise<MyVote[]>): Promise<VoteState> => {
    let myVotes: MyVote[] = [];
    try {
      myVotes = await read();
    } catch {
      deps.log("warn", "my_votes_failed", { form });
    }
    return { ...state, myVotes };
  };

  if (deps.member) {
    const bad = checkInputs();
    if (bad) return { ...bad, myVotes: [] };
    const member = deps.member;
    try {
      await member.memberCastVote(code, category as never, candidateId);
    } catch (error) {
      return withVotes(doorFailure(form, error, deps, () => null), () => member.memberMyVotes(code));
    }
    return withVotes({ status: "ok", message: ROOM_MESSAGES.voted, fieldErrors: {} }, () => member.memberMyVotes(code));
  }

  const g = await guestPass(form, raw, deps, checkInputs);
  if (g.pass === false) return { ...g.result, myVotes: [] };
  if (g.pass === "honeypot") return { status: "ok", message: ROOM_MESSAGES.voted, fieldErrors: {}, myVotes: [], verified: true };
  const read = () => g.gate.doors.roomMyVotes({ gateSecret: g.gate.gateSecret, code, ballotToken: g.token });
  try {
    await g.gate.doors.roomCastVote({ gateSecret: g.gate.gateSecret, ipHash: g.ipHash, code, ballotToken: g.token, category: category as never, candidateId });
  } catch (error) {
    const failed = { ...doorFailure(form, error, deps, () => null), verified: true };
    const state = await withVotes(failed, read);
    return isRoomError(error) && error.reason === "members_only" ? { ...state, signIn: true } : state;
  }
  deps.log("info", "saved", { form });
  return withVotes({ status: "ok", message: ROOM_MESSAGES.voted, fieldErrors: {}, verified: true }, read);
}

// Feedback slips -------------------------------------------------------------------------

const SLIP_FIELD: Record<string, string> = { target_id: "target_id", went_well: "went_well", try_next: "try_next", feedback: "went_well", writer_name: "writer_name" };

export async function submitSlip(code: string, raw: Raw, deps: RoomDeps): Promise<SlipState> {
  const form = "room_slip";
  const input = { targetId: (raw.target_id ?? "").trim(), wentWell: text(raw.went_well), tryNext: text(raw.try_next), writerName: oneLine(raw.writer_name) };
  const checkInputs = (): Base | null => {
    const errors: Record<string, string> = {};
    if (!UUID.test(input.targetId)) errors.target_id = ROOM_MESSAGES.chooseSpeaker;
    if (input.wentWell === null && input.tryNext === null) errors.went_well = ROOM_MESSAGES.writeSomething;
    if (input.wentWell && len(input.wentWell) > FEEDBACK_LIMITS.slipText) errors.went_well = ROOM_MESSAGES.slipTooLong;
    if (input.tryNext && len(input.tryNext) > FEEDBACK_LIMITS.slipText) errors.try_next = ROOM_MESSAGES.slipTooLong;
    if (input.writerName && len(input.writerName) > FEEDBACK_LIMITS.name) errors.writer_name = ROOM_MESSAGES.nameTooLong;
    const first = Object.values(errors)[0];
    return first ? fail(Object.keys(errors).length === 1 ? first : ROOM_MESSAGES.fixBoxes, errors) : null;
  };
  const field = (detail: string | null) => (detail ? (SLIP_FIELD[detail] ?? null) : null);
  const ok: Base = { status: "ok", message: ROOM_MESSAGES.slipSent, fieldErrors: {} };

  if (deps.member) {
    const bad = checkInputs();
    if (bad) return bad;
    try {
      await deps.member.memberSubmitSlip(code, input);
    } catch (error) {
      return doorFailure(form, error, deps, field);
    }
    return ok;
  }
  const g = await guestPass(form, raw, deps, checkInputs);
  if (g.pass === false) return g.result;
  if (g.pass === "honeypot") return { ...ok, verified: true };
  try {
    await g.gate.doors.roomSubmitSlip({ gateSecret: g.gate.gateSecret, ipHash: g.ipHash, code, ...input });
  } catch (error) {
    return { ...doorFailure(form, error, deps, field), verified: true };
  }
  deps.log("info", "saved", { form });
  return { ...ok, verified: true };
}

// Rating ---------------------------------------------------------------------------------

const RATE_FIELD: Record<string, string> = { stars: "stars", enjoyed: "enjoyed", improve: "improve", come_again: "come_again", name: "name" };

export async function rateMeeting(code: string, raw: Raw, deps: RoomDeps): Promise<RateState> {
  const form = "room_rating";
  const starsText = (raw.stars ?? "").trim();
  const stars = /^[1-5]$/.test(starsText) ? Number(starsText) : NaN;
  const comeRaw = (raw.come_again ?? "").trim();
  const input = {
    stars,
    enjoyed: text(raw.enjoyed),
    improve: text(raw.improve),
    // Asked of guests only (members come every week).
    comeAgain: deps.member ? null : ((comeRaw || null) as ComeAgain | null),
    name: oneLine(raw.name),
  };
  const checkInputs = (): Base | null => {
    const errors: Record<string, string> = {};
    if (!Number.isInteger(stars)) errors.stars = ROOM_MESSAGES.chooseStars;
    if (input.comeAgain !== null && !COME_AGAIN.includes(input.comeAgain)) errors.come_again = ROOM_MESSAGES.chooseComeAgain;
    if (input.enjoyed && len(input.enjoyed) > FEEDBACK_LIMITS.ratingText) errors.enjoyed = ROOM_MESSAGES.ratingTooLong;
    if (input.improve && len(input.improve) > FEEDBACK_LIMITS.ratingText) errors.improve = ROOM_MESSAGES.ratingTooLong;
    if (input.name && len(input.name) > FEEDBACK_LIMITS.name) errors.name = ROOM_MESSAGES.nameTooLong;
    const values = Object.values(errors);
    return values.length > 0 ? fail(values.length === 1 ? values[0] : ROOM_MESSAGES.chooseStars, errors) : null;
  };
  const field = (detail: string | null) => (detail ? (RATE_FIELD[detail] ?? null) : null);
  const ok: Base = { status: "ok", message: ROOM_MESSAGES.rated, fieldErrors: {} };

  if (deps.member) {
    const bad = checkInputs();
    if (bad) return bad;
    try {
      await deps.member.memberRateMeeting(code, input);
    } catch (error) {
      return doorFailure(form, error, deps, field);
    }
    return ok;
  }
  const g = await guestPass(form, raw, deps, checkInputs);
  if (g.pass === false) return g.result;
  if (g.pass === "honeypot") return { ...ok, verified: true };
  try {
    await g.gate.doors.roomRateMeeting({ gateSecret: g.gate.gateSecret, ipHash: g.ipHash, code, ballotToken: g.token, ...input });
  } catch (error) {
    return { ...doorFailure(form, error, deps, field), verified: true };
  }
  deps.log("info", "saved", { form });
  return { ...ok, verified: true };
}
