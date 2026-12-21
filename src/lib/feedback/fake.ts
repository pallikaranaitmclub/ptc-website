import { createHash, randomBytes } from "node:crypto";
import type { FakeMeetingRow, FakeStore } from "@/lib/forms/backend/fake";
import { indiaDate } from "@/lib/forms/visit-dates";
import { notInTime } from "@/lib/meeting-day/fake";
import { slotKind } from "@/lib/roles/site-booking";
import type { FakeMeetingRoomRow, FakeVoteCandidateRow } from "./fake-tables";
import {
  RoomError,
  VOTE_CATEGORIES,
  isVoteCategory,
  type HostRoom,
  type MyFeedbackSlip,
  type MyRoom,
  type MyVote,
  type PublicRoom,
  type RatingInput,
  type RoomGateDoors,
  type RoomSessionDoors,
  type SlipInput,
  type VoteCategory,
  type VoteResult,
  type VotingStatus,
} from "./types";

/**
 * The feedback and voting doors on the fake store, for tests and local runs
 * only (the fake backend is refused in production, src/lib/forms/config.ts).
 * They copy 20261221090000_feedback_voting.sql: the order of the checks, the
 * limits, the error reasons, the India-date window and the stored 4-hour close.
 * Guest ballot tokens are kept only as their sha256, as in the database.
 */

const DAY_MS = 86_400_000;
const AUTO_CLOSE_MS = 4 * 3_600_000;
const BAD_CHARS = /[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const BAD_NAME_CHARS = /[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

const invalid = (field: string): never => {
  throw new RoomError("invalid_input", field);
};
const len = (v: string) => [...v].length;
const addDays = (ymd: string, days: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const nameKey = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();
const categoryOrder = (c: VoteCategory) => VOTE_CATEGORIES.indexOf(c);
const byName = (a: string, b: string) => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0);

/** As private.room_text. */
export function roomText(value: string | null, field: string, max: number, multiline: boolean, required: boolean): string | null {
  let v: string | null;
  if (value === null) v = null;
  else if (multiline) v = value.replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(/^[ \n]+|[ \n]+$/g, "") || null;
  else v = value.replace(/\s+/g, " ").replace(/^ +| +$/g, "") || null;
  if (v === null && required) invalid(field);
  if (v !== null && BAD_CHARS.test(v)) invalid(field);
  if (v !== null && len(v) > max) invalid(field);
  return v;
}

/** As private.ballot_hash. */
export function ballotHash(token: string): string {
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) invalid("ballot_token");
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** As private.vote_category. */
export function voteCategory(roleName: string): VoteCategory {
  const kind = slotKind(roleName);
  if (kind === "speech") return "best_speaker";
  if (kind === "table_topics") return "best_table_topics";
  if (/^(speech )?evaluator( [0-9]{1,2})?$/.test(nameKey(roleName))) return "best_evaluator";
  return "best_role_player";
}

type Room = { meeting: FakeMeetingRow; room: FakeMeetingRoomRow; indiaDate: string; status: VotingStatus; windowOpen: boolean };

class FakeRooms {
  constructor(
    protected readonly store: FakeStore,
    protected readonly now: () => Date,
  ) {}

  protected get s() {
    return this.store.state;
  }

  protected today(): string {
    return indiaDate(this.now());
  }

  protected id(): string {
    return crypto.randomUUID();
  }

  /** As private.voting_state: open turns closed at the close time stored when it opened. */
  protected effective(room: FakeMeetingRoomRow): VotingStatus {
    const closeAt = room.voting_close_at ? Date.parse(room.voting_close_at) : NaN;
    return room.voting_status === "open" && !(this.now().getTime() < closeAt) ? "closed" : room.voting_status;
  }

  /** As private.meeting_t360_id. */
  protected t360Of(meeting: FakeMeetingRow): string | null {
    const date = indiaDate(new Date(meeting.starts_at));
    const same = this.s.t360_meetings.filter((t) => t.meeting_date === date);
    const other = this.s.meetings.some((m) => m.id !== meeting.id && m.status === "published" && indiaDate(new Date(m.starts_at)) === date);
    return same.length === 1 && !other ? same[0].t360_meeting_id : null;
  }

  /**
   * As private.slip_targets: the meeting's speech roles held by members with
   * a login (website slots, or the booked T360 roles of its India date), one
   * per person (their first role by name), by slot or T360 role row id.
   */
  protected slipTargets(meeting: FakeMeetingRow): { targetId: string; personId: string; fullName: string }[] {
    const roles =
      (meeting.role_booking ?? "t360") === "site"
        ? this.s.meeting_role_slots.filter((x) => x.meeting_id === meeting.id).map((x) => ({ id: x.id, role: x.role_name, person: x.person_id }))
        : this.s.meeting_roles.filter((x) => x.t360_meeting_id === this.t360Of(meeting) && x.status === "booked").map((x) => ({ id: x.id, role: x.role_name, person: x.person_id }));
    const byPerson = new Map<string, { targetId: string; personId: string; fullName: string; role: string }>();
    for (const r of roles) {
      if (!r.person || slotKind(r.role) !== "speech") continue;
      const p = this.s.people.find((x) => x.id === r.person && x.auth_user_id);
      if (!p) continue;
      const seen = byPerson.get(p.id);
      if (!seen || r.role < seen.role || (r.role === seen.role && r.id < seen.targetId)) byPerson.set(p.id, { targetId: r.id, personId: p.id, fullName: p.full_name, role: r.role });
    }
    return [...byPerson.values()].map(({ targetId, personId, fullName }) => ({ targetId, personId, fullName }));
  }

  /** The room of every meeting (the database makes it with the meeting; the fake on first use). */
  protected roomOf(meeting: FakeMeetingRow): FakeMeetingRoomRow {
    let room = this.s.meeting_rooms.find((r) => r.meeting_id === meeting.id);
    if (!room) {
      room = { meeting_id: meeting.id, code: randomBytes(8).toString("hex"), voting_status: "not_open", voting_opened_at: null, voting_closed_at: null };
      this.s.meeting_rooms.push(room);
      this.store.persist();
    }
    return room;
  }

  /** As private.room_lookup. */
  protected lookup(code: string): Room | null {
    if (!/^[0-9a-f]{16}$/.test(code)) return null;
    const room = this.s.meeting_rooms.find((r) => r.code === code);
    const meeting = room && this.s.meetings.find((m) => m.id === room.meeting_id && m.status === "published");
    if (!room || !meeting) return null;
    const date = indiaDate(new Date(meeting.starts_at));
    const today = this.today();
    if (today > addDays(date, 7)) return null;
    return { meeting, room, indiaDate: date, status: this.effective(room), windowOpen: today >= date };
  }

  protected forWriting(code: string): Room {
    const r = this.lookup(code);
    if (!r) throw new RoomError("room_not_found");
    if (!r.windowOpen) throw new RoomError("room_not_open");
    return r;
  }

  protected forVoting(code: string): Room {
    const r = this.lookup(code);
    if (!r) throw new RoomError("room_not_found");
    if (r.status !== "open") throw new RoomError("voting_not_open");
    return r;
  }

  protected checkChoice(meetingId: string, category: string, candidateId: string): asserts category is VoteCategory {
    if (!isVoteCategory(category)) invalid("category");
    if (!this.s.vote_candidates.some((c) => c.id === candidateId && c.meeting_id === meetingId && c.category === category)) invalid("candidate_id");
  }

  protected saveVote(ballotId: string, meetingId: string, category: VoteCategory, candidateId: string): void {
    const v = this.s.votes.find((x) => x.ballot_id === ballotId && x.category === category);
    if (v) v.candidate_id = candidateId;
    else this.s.votes.push({ ballot_id: ballotId, meeting_id: meetingId, category, candidate_id: candidateId });
    this.store.persist();
  }

  protected hourlyLimit(form: string, key: string, max: number): void {
    const since = this.now().getTime() - 3_600_000;
    const count = this.s.form_rate_limits.filter((r) => r.form === form && r.ip_hash === key && Date.parse(r.created_at) > since).length;
    if (count >= max) throw new RoomError("rate_limited");
    this.s.form_rate_limits.push({ form, ip_hash: key, created_at: this.now().toISOString() });
  }

  protected membersOnly(): boolean {
    return this.s.site_settings.find((x) => x.key === "vote.members_only")?.value === true;
  }

  /** As private.slip_speaker. */
  protected slipSpeaker(meeting: FakeMeetingRow, targetId: string): string {
    const t = this.slipTargets(meeting).find((x) => x.targetId === targetId);
    if (!t) invalid("target_id");
    return t!.personId;
  }

  protected slipInputs(input: SlipInput) {
    const wentWell = roomText(input.wentWell, "went_well", 500, true, false);
    const tryNext = roomText(input.tryNext, "try_next", 500, true, false);
    if (wentWell === null && tryNext === null) invalid("feedback");
    return { wentWell, tryNext, writerName: roomText(input.writerName, "writer_name", 100, false, false) };
  }

  protected insertSlip(meetingId: string, speaker: string, v: ReturnType<FakeRooms["slipInputs"]>): string {
    const id = this.id();
    this.s.feedback_slips.push({ id, meeting_id: meetingId, speaker_person_id: speaker, went_well: v.wentWell, try_next: v.tryNext, writer_name: v.writerName, created_at: this.now().toISOString() });
    this.store.persist();
    return id;
  }

  /** As private.rating_inputs. */
  protected ratingInputs(input: RatingInput) {
    if (!Number.isInteger(input.stars) || input.stars < 1 || input.stars > 5) invalid("stars");
    const come = input.comeAgain === null ? null : String(input.comeAgain).trim() || null;
    if (come !== null && !["yes", "maybe", "no"].includes(come)) invalid("come_again");
    return {
      enjoyed: roomText(input.enjoyed, "enjoyed", 1000, true, false),
      improve: roomText(input.improve, "improve", 1000, true, false),
      comeAgain: come as RatingInput["comeAgain"],
      name: roomText(input.name, "name", 100, false, false),
    };
  }

  /** As private.save_rating. */
  protected saveRating(meetingId: string, key: string, stars: number, v: ReturnType<FakeRooms["ratingInputs"]>, isMember: boolean): string {
    const at = this.now().toISOString();
    const author = this.s.meeting_rating_authors.find((a) => a.meeting_id === meetingId && a.author_key === key);
    const row = author && this.s.meeting_ratings.find((r) => r.id === author.rating_id);
    if (row) {
      Object.assign(row, { stars, enjoyed: v.enjoyed, improve: v.improve, come_again: v.comeAgain, name: v.name, is_member: isMember, updated_at: at });
      this.store.persist();
      return row.id;
    }
    const id = this.id();
    this.s.meeting_ratings.push({ id, meeting_id: meetingId, stars, enjoyed: v.enjoyed, improve: v.improve, come_again: v.comeAgain, name: v.name, is_member: isMember, created_at: at, updated_at: at });
    this.s.meeting_rating_authors.push({ rating_id: id, meeting_id: meetingId, author_key: key });
    this.store.persist();
    return id;
  }

  protected candidatesOf(meetingId: string): FakeVoteCandidateRow[] {
    return this.s.vote_candidates
      .filter((c) => c.meeting_id === meetingId)
      .sort((a, b) => categoryOrder(a.category) - categoryOrder(b.category) || byName(a.name, b.name) || (a.id < b.id ? -1 : 1));
  }
}

/** The guest doors (gate secret) and the public read door. */
export class FakeRoomGate extends FakeRooms implements RoomGateDoors {
  constructor(
    store: FakeStore,
    private readonly gateSecret: string | null,
    now: () => Date = () => new Date(),
  ) {
    super(store, now);
  }

  private gate(secret: string): void {
    if (!this.gateSecret || secret !== this.gateSecret) throw new RoomError("gate");
  }

  private ip(ipHash: string): string {
    const v = ipHash.trim();
    if (!v || len(v) > 128) invalid("ip_hash");
    return v;
  }

  async publicMeetingRoom(code: string): Promise<PublicRoom | null> {
    const r = this.lookup(code);
    if (!r) return null;
    const candidates = this.candidatesOf(r.meeting.id);
    return {
      meetingNumber: r.meeting.number,
      title: r.meeting.title,
      startsAt: new Date(r.meeting.starts_at).toISOString(),
      indiaDate: r.indiaDate,
      windowOpen: r.windowOpen,
      windowEndsOn: addDays(r.indiaDate, 7),
      checkInOpen: r.indiaDate === this.today(),
      votingStatus: r.status,
      membersOnly: this.membersOnly(),
      candidates: r.status === "open" ? candidates.map((c) => ({ candidateId: c.id, category: c.category, name: c.name })) : [],
      slipTargets: r.windowOpen
        ? this.slipTargets(r.meeting)
            .sort((a, b) => byName(a.fullName, b.fullName) || (a.targetId < b.targetId ? -1 : 1))
            .map((t) => ({ targetId: t.targetId, fullName: t.fullName }))
        : [],
    };
  }

  async roomCastVote(a: Parameters<RoomGateDoors["roomCastVote"]>[0]): Promise<void> {
    this.gate(a.gateSecret);
    const ip = this.ip(a.ipHash);
    const hash = ballotHash(a.ballotToken);
    const r = this.forVoting(a.code);
    if (this.membersOnly()) throw new RoomError("members_only");
    this.checkChoice(r.meeting.id, a.category, a.candidateId);
    let ballot = this.s.vote_ballots.find((b) => b.meeting_id === r.meeting.id && b.token_hash === hash);
    if (!ballot) {
      this.hourlyLimit("vote_ballot", ip, 60);
      ballot = { id: this.id(), meeting_id: r.meeting.id, person_id: null, token_hash: hash };
      this.s.vote_ballots.push(ballot);
    }
    this.saveVote(ballot.id, r.meeting.id, a.category, a.candidateId);
  }

  async roomMyVotes(a: Parameters<RoomGateDoors["roomMyVotes"]>[0]): Promise<MyVote[]> {
    this.gate(a.gateSecret);
    const hash = ballotHash(a.ballotToken);
    const r = this.lookup(a.code);
    const ballot = r && this.s.vote_ballots.find((b) => b.meeting_id === r.meeting.id && b.token_hash === hash);
    if (!ballot) return [];
    return this.s.votes
      .filter((v) => v.ballot_id === ballot.id)
      .sort((x, y) => (x.category < y.category ? -1 : 1))
      .map((v) => ({ category: v.category, candidateId: v.candidate_id }));
  }

  async roomSubmitSlip(a: Parameters<RoomGateDoors["roomSubmitSlip"]>[0]): Promise<string> {
    this.gate(a.gateSecret);
    const ip = this.ip(a.ipHash);
    const r = this.forWriting(a.code);
    const speaker = this.slipSpeaker(r.meeting, a.targetId);
    const v = this.slipInputs(a);
    this.hourlyLimit("feedback_slip", ip, 30);
    return this.insertSlip(r.meeting.id, speaker, v);
  }

  async roomRateMeeting(a: Parameters<RoomGateDoors["roomRateMeeting"]>[0]): Promise<string> {
    this.gate(a.gateSecret);
    const ip = this.ip(a.ipHash);
    const hash = ballotHash(a.ballotToken);
    const r = this.forWriting(a.code);
    const v = this.ratingInputs(a);
    this.hourlyLimit("meeting_rating", ip, 30);
    return this.saveRating(r.meeting.id, `t:${hash}`, a.stars, v, false);
  }
}

/** The doors of one signed-in login (auth.uid() = userId). */
export class FakeRoomSession extends FakeRooms implements RoomSessionDoors {
  constructor(
    store: FakeStore,
    private readonly userId: string,
    now: () => Date = () => new Date(),
  ) {
    super(store, now);
  }

  private personId(): string | null {
    return this.s.people.find((p) => p.auth_user_id === this.userId)?.id ?? null;
  }

  /** As private.member_person_id. */
  private member(): string {
    const p = this.personId();
    if (!p) throw new RoomError("no_linked_person");
    return p;
  }

  private isAdmin(): boolean {
    return this.s.admin_users.some((a) => a.user_id === this.userId);
  }

  /** As private.person_is_tmod. */
  private isTmod(meeting: FakeMeetingRow, personId: string | null): boolean {
    if (!personId) return false;
    if ((meeting.role_booking ?? "t360") === "site") {
      return this.s.meeting_role_slots.some((s) => s.meeting_id === meeting.id && s.person_id === personId && slotKind(s.role_name) === "tmod");
    }
    const t360 = this.t360Of(meeting);
    return this.s.meeting_roles.some((r) => r.t360_meeting_id === t360 && r.status === "booked" && r.person_id === personId && slotKind(r.role_name) === "tmod");
  }

  private checkHost(meeting: FakeMeetingRow): void {
    if (this.isAdmin()) return;
    if (!this.isTmod(meeting, this.personId())) throw new RoomError("not_room_host");
  }

  /** As private.room_host. */
  private host(number: number): FakeMeetingRow {
    const meeting = this.s.meetings.find((m) => m.number === number);
    if (!meeting) throw new RoomError("meeting_not_found");
    this.checkHost(meeting);
    return meeting;
  }

  private candidateHost(candidateId: string): { meeting: FakeMeetingRow; candidate: FakeVoteCandidateRow } {
    const candidate = this.s.vote_candidates.find((c) => c.id === candidateId);
    const meeting = candidate && this.s.meetings.find((m) => m.id === candidate.meeting_id);
    if (!candidate || !meeting) throw new RoomError("candidate_not_found");
    this.checkHost(meeting);
    return { meeting, candidate };
  }

  /** As private.lock_candidates. */
  private lock(meeting: FakeMeetingRow): void {
    if (this.roomOf(meeting).voting_status !== "not_open") throw new RoomError("voting_started");
  }

  private duplicate(meetingId: string, category: VoteCategory, name: string, personId: string | null, except: string | null = null): boolean {
    return this.s.vote_candidates.some(
      (c) => c.id !== except && c.meeting_id === meetingId && c.category === category && (nameKey(c.name) === nameKey(name) || (personId !== null && c.person_id === personId)),
    );
  }

  async isLinkedMember(): Promise<boolean> {
    return this.personId() !== null;
  }

  async memberCastVote(code: string, category: VoteCategory, candidateId: string): Promise<void> {
    const person = this.member();
    const r = this.forVoting(code);
    this.checkChoice(r.meeting.id, category, candidateId);
    let ballot = this.s.vote_ballots.find((b) => b.meeting_id === r.meeting.id && b.person_id === person);
    if (!ballot) {
      ballot = { id: this.id(), meeting_id: r.meeting.id, person_id: person, token_hash: null };
      this.s.vote_ballots.push(ballot);
    }
    this.saveVote(ballot.id, r.meeting.id, category, candidateId);
  }

  async memberMyVotes(code: string): Promise<MyVote[]> {
    const person = this.personId();
    const r = this.lookup(code);
    const ballot = person && r && this.s.vote_ballots.find((b) => b.meeting_id === r.meeting.id && b.person_id === person);
    if (!ballot) return [];
    return this.s.votes.filter((v) => v.ballot_id === ballot.id).sort((x, y) => (x.category < y.category ? -1 : 1)).map((v) => ({ category: v.category, candidateId: v.candidate_id }));
  }

  async memberSubmitSlip(code: string, input: SlipInput): Promise<string> {
    const person = this.member();
    const r = this.forWriting(code);
    const speaker = this.slipSpeaker(r.meeting, input.targetId);
    const v = this.slipInputs(input);
    // As the SQL: a hash of the person with a fixed label, never the person id.
    this.hourlyLimit("feedback_slip", `member:${createHash("sha256").update(`ptc.feedback_slip.member.${person}`, "utf8").digest("hex")}`, 30);
    return this.insertSlip(r.meeting.id, speaker, v);
  }

  async memberRateMeeting(code: string, input: RatingInput): Promise<string> {
    const person = this.member();
    const r = this.forWriting(code);
    const v = this.ratingInputs(input);
    return this.saveRating(r.meeting.id, `p:${person}`, input.stars, v, true);
  }

  async memberMyFeedbackSlips(): Promise<MyFeedbackSlip[]> {
    const person = this.personId();
    if (!person) return [];
    return this.s.feedback_slips
      .filter((x) => x.speaker_person_id === person)
      .flatMap((x) => {
        const m = this.s.meetings.find((mm) => mm.id === x.meeting_id);
        return m ? [{ x, m }] : [];
      })
      .sort((a, b) => Date.parse(b.m.starts_at) - Date.parse(a.m.starts_at) || Date.parse(b.x.created_at) - Date.parse(a.x.created_at))
      .map(({ x, m }) => ({
        slipId: x.id,
        meetingNumber: m.number,
        meetingTitle: m.title,
        meetingStartsAt: new Date(m.starts_at).toISOString(),
        wentWell: x.went_well,
        tryNext: x.try_next,
        writerName: x.writer_name,
        createdAt: x.created_at,
      }));
  }

  async memberMeetingRoom(number: number): Promise<HostRoom> {
    const m = this.host(number);
    const room = this.roomOf(m);
    const date = indiaDate(new Date(m.starts_at));
    return {
      meetingId: m.id,
      meetingNumber: m.number,
      title: m.title,
      status: m.status,
      startsAt: new Date(m.starts_at).toISOString(),
      indiaDate: date,
      windowEndsOn: addDays(date, 7),
      roomCode: room.code,
      votingStatus: this.effective(room),
      votingOpenedAt: room.voting_opened_at,
      votingClosedAt: room.voting_closed_at,
      autoCloseAt: room.voting_close_at ?? new Date(Date.parse(m.starts_at) + AUTO_CLOSE_MS).toISOString(),
      candidates: this.candidatesOf(m.id).map((c) => ({ candidateId: c.id, category: c.category, name: c.name, personId: c.person_id })),
      winners: this.s.vote_winners
        .filter((w) => w.meeting_id === m.id)
        .sort((a, b) => categoryOrder(a.category) - categoryOrder(b.category))
        .map((w) => ({ category: w.category, candidateName: w.candidate_name, personId: w.person_id })),
    };
  }

  async memberMyRooms(): Promise<MyRoom[]> {
    const today = this.today();
    const person = this.personId();
    return this.s.meetings
      .filter((m) => {
        if (m.status !== "published") return false;
        const d = indiaDate(new Date(m.starts_at));
        return d >= addDays(today, -7) && d <= addDays(today, 7) && (this.isAdmin() || this.isTmod(m, person));
      })
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
      .map((m) => ({ meetingId: m.id, meetingNumber: m.number, title: m.title, startsAt: new Date(m.starts_at).toISOString(), votingStatus: this.effective(this.roomOf(m)) }));
  }

  async fillCandidates(number: number): Promise<number> {
    const m = this.host(number);
    this.lock(m);
    const nameOf = (personId: string | null, fallback: string | null) => (personId && this.s.people.find((p) => p.id === personId)?.full_name) || fallback;
    const roles =
      (m.role_booking ?? "t360") === "site"
        ? this.s.meeting_role_slots.filter((x) => x.meeting_id === m.id && (x.person_id || x.guest_name)).map((x) => ({ role: x.role_name, person: x.person_id, name: nameOf(x.person_id, x.guest_name) }))
        : this.s.meeting_roles.filter((x) => x.t360_meeting_id === this.t360Of(m) && x.status === "booked").map((x) => ({ role: x.role_name, person: x.person_id, name: nameOf(x.person_id, x.t360_name) }));
    const seen = new Set<string>();
    let added = 0;
    for (const r of [...roles].sort((a, b) => (a.role < b.role ? -1 : a.role > b.role ? 1 : 0))) {
      const name = [...(r.name ?? "").replace(/\s+/g, " ").trim()].slice(0, 100).join("").trim();
      if (!name || BAD_NAME_CHARS.test(name)) continue;
      const category = voteCategory(r.role);
      const key = `${category}|${r.person ?? nameKey(name)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (this.duplicate(m.id, category, name, r.person)) continue;
      this.s.vote_candidates.push({ id: this.id(), meeting_id: m.id, category, name, person_id: r.person });
      added++;
    }
    this.store.persist();
    return added;
  }

  async addCandidate(number: number, category: VoteCategory, name: string): Promise<string> {
    const m = this.host(number);
    if (!isVoteCategory(category)) invalid("category");
    const v = roomText(name, "name", 100, false, true)!;
    this.lock(m);
    if (this.duplicate(m.id, category, v, null)) throw new RoomError("duplicate_candidate");
    const id = this.id();
    this.s.vote_candidates.push({ id, meeting_id: m.id, category, name: v, person_id: null });
    this.store.persist();
    return id;
  }

  async renameCandidate(candidateId: string, name: string): Promise<void> {
    const { meeting, candidate } = this.candidateHost(candidateId);
    const v = roomText(name, "name", 100, false, true)!;
    this.lock(meeting);
    if (this.duplicate(meeting.id, candidate.category, v, null, candidate.id)) throw new RoomError("duplicate_candidate");
    candidate.name = v;
    this.store.persist();
  }

  async removeCandidate(candidateId: string): Promise<void> {
    const { meeting } = this.candidateHost(candidateId);
    this.lock(meeting);
    this.s.vote_candidates = this.s.vote_candidates.filter((c) => c.id !== candidateId);
    this.s.votes = this.s.votes.filter((v) => v.candidate_id !== candidateId);
    this.store.persist();
  }

  async setVoting(number: number, status: "open" | "closed"): Promise<VotingStatus> {
    const m = this.host(number);
    if (status !== "open" && status !== "closed") invalid("status");
    const room = this.roomOf(m);
    const state = this.effective(room);
    const now = this.now();
    if (status === "open") {
      // not_open -> open -> closed, never back.
      if (state === "open") return "open";
      if (room.voting_status === "closed") throw new RoomError("voting_closed");
      const closeAt = Date.parse(m.starts_at) + AUTO_CLOSE_MS;
      if (room.voting_status === "open" || now.getTime() >= closeAt) throw new RoomError("voting_auto_closed");
      if (this.today() < indiaDate(new Date(m.starts_at))) throw new RoomError("too_early");
      if (!this.s.vote_candidates.some((c) => c.meeting_id === m.id)) throw new RoomError("no_candidates");
      Object.assign(room, { voting_status: "open", voting_opened_at: now.toISOString(), voting_closed_at: null, voting_close_at: new Date(closeAt).toISOString() });
      this.store.persist();
      return "open";
    }
    if (state === "closed") return "closed";
    if (state !== "open") throw new RoomError("voting_not_open");
    Object.assign(room, { voting_status: "closed", voting_closed_at: now.toISOString() });
    this.store.persist();
    return "closed";
  }

  async voteResults(number: number): Promise<VoteResult[]> {
    const m = this.host(number);
    return this.s.vote_candidates
      .filter((c) => c.meeting_id === m.id)
      .map((c) => ({
        category: c.category,
        candidateId: c.id,
        name: c.name,
        personId: c.person_id,
        votes: this.s.votes.filter((v) => v.candidate_id === c.id).length,
        notInTime: notInTime(this.s, m.id, c.category, c.name, c.person_id),
      }))
      .sort((a, b) => categoryOrder(a.category) - categoryOrder(b.category) || b.votes - a.votes || byName(a.name, b.name) || (a.candidateId < b.candidateId ? -1 : 1));
  }

  async saveWinner(number: number, category: VoteCategory, candidateId: string | null): Promise<void> {
    const m = this.host(number);
    if (!isVoteCategory(category)) invalid("category");
    if (this.effective(this.roomOf(m)) !== "closed") throw new RoomError("voting_not_closed");
    if (!this.isAdmin() && this.today() > addDays(indiaDate(new Date(m.starts_at)), 7)) throw new RoomError("room_closed");
    const rest = this.s.vote_winners.filter((w) => !(w.meeting_id === m.id && w.category === category));
    if (candidateId === null) {
      this.s.vote_winners = rest;
      this.store.persist();
      return;
    }
    const c = this.s.vote_candidates.find((x) => x.id === candidateId && x.meeting_id === m.id && x.category === category);
    if (!c) invalid("candidate_id");
    const old = this.s.vote_winners.find((w) => w.meeting_id === m.id && w.category === category);
    this.s.vote_winners = [...rest, { id: old?.id ?? this.id(), meeting_id: m.id, category, candidate_name: c!.name, person_id: c!.person_id }];
    this.store.persist();
  }
}
