/**
 * The weekly announcement cycle's planner (spec "Weekly announcement cycle",
 * scenarios 1 to 5). Meeting #106 is booked on the website for Sunday
 * 3 January 2027 (the spec says "Sun 4 Jan"; 4 January 2027 is a Monday, so the
 * test keeps the weekdays) at 4:00 PM India time (10:30 UTC); the job runs at 6:30 PM
 * India time (13:00 UTC). Invented names and example.com addresses only.
 */
import { describe, expect, it } from "vitest";
import { EMPTY_DETAILS } from "@/lib/roles/site-booking";
import { missingDetails, planWeekly, weeklyMeeting, windowMessage, type WeeklyInput, type WeeklyLogRow, type WeeklyMeeting, type WeeklyPerson, type WeeklySlot } from "./planner";

const at = (iso: string) => new Date(iso);
const MON = at("2026-12-28T13:00:00Z");
const TUE = at("2026-12-29T13:00:00Z");
const WED = at("2026-12-30T13:00:00Z");
const THU = at("2026-12-31T13:00:00Z");
const FRI = at("2027-01-01T13:00:00Z");
const SAT = at("2027-01-02T13:00:00Z");
const SUN_BEFORE = at("2026-12-27T13:00:00Z");

const meeting = (over: Partial<WeeklyMeeting> = {}): WeeklyMeeting => ({
  id: "m106",
  number: 106,
  title: "Meeting #106",
  theme: null,
  startsAt: "2027-01-03T10:30:00.000Z",
  endsAt: "2027-01-03T12:30:00.000Z",
  status: "published",
  roleBooking: "site",
  venueOverride: null,
  agendaPlan: null,
  ...over,
});
const T360_MEETING = meeting({ id: "m105", number: 105, startsAt: "2026-12-31T10:30:00.000Z", endsAt: null, roleBooking: "t360" });

const person = (id: string, fullName: string, over: Partial<WeeklyPerson> = {}): WeeklyPerson => ({
  id,
  fullName,
  email: `${id}@example.com`,
  kind: "member",
  weeklyEmails: true,
  token: "a".repeat(64),
  ...over,
});
const ASHA = person("asha", "Asha Testmember");
const RAVI = person("ravi", "Ravi Testmember");
const PEOPLE: WeeklyPerson[] = [
  ASHA,
  RAVI,
  person("alumni", "Old Alumnus", { kind: "alumni" }),
  person("chief", "Chief Guest", { kind: "guest_of_honour" }),
  person("noemail", "No Email", { email: null }),
  person("blank", "Blank Email", { email: "   " }),
];

const slot = (id: string, roleName: string, personId: string | null = null, over: Partial<WeeklySlot> = {}): WeeklySlot => ({
  id,
  meetingId: "m106",
  roleName,
  personId,
  holderName: personId === null ? null : (PEOPLE.find((p) => p.id === personId)?.fullName ?? null),
  guest: false,
  details: EMPTY_DETAILS,
  ...over,
});

const input = (now: Date, over: Partial<WeeklyInput> = {}): WeeklyInput => ({
  now,
  meetings: [T360_MEETING, meeting()],
  slots: [slot("s1", "Timer", "asha"), slot("s2", "Prepared Speaker 1"), slot("s3", "General Evaluator"), slot("s4", "Listener")],
  people: PEOPLE,
  log: [],
  ...over,
});

const due = (i: WeeklyInput) => planWeekly(i).due.map((d) => d.personId);

describe("which meeting and which message", () => {
  it("scenario 1: on Monday 28 Dec at 6:30 PM members with an email get Roles open", () => {
    const plan = planWeekly(input(MON));
    expect(plan.meeting?.number).toBe(106);
    expect(plan.message).toBe("roles_open");
    expect(plan.due).toEqual([
      { message: "roles_open", personId: "asha" },
      { message: "roles_open", personId: "ravi" },
    ]);
  });

  it("scenario 1: a meeting booked in T360 gets nothing", () => {
    expect(weeklyMeeting(MON, [T360_MEETING])).toBeNull();
    const plan = planWeekly(input(at("2026-12-25T13:00:00Z"), { meetings: [T360_MEETING] }));
    expect(plan).toMatchObject({ meeting: null, message: null, due: [] });
  });

  it("only the next published website meeting starting within 7 days", () => {
    expect(weeklyMeeting(MON, [meeting({ status: "draft" })])).toBeNull();
    expect(weeklyMeeting(at("2026-12-27T10:29:00Z"), [meeting()])).toBeNull(); // 7 days and a minute before
    expect(weeklyMeeting(at("2026-12-27T10:30:00Z"), [meeting()])?.number).toBe(106);
    expect(weeklyMeeting(at("2027-01-03T10:30:00Z"), [meeting()])).toBeNull(); // started
    const later = meeting({ id: "m107", number: 107, startsAt: "2027-01-04T10:30:00.000Z" });
    expect(weeklyMeeting(MON, [later, meeting()])?.number).toBe(106);
  });

  it("the day counts in India dates: 6 and 5 days before is Roles open, 4 and 3 Still open, 2 details, 1 and the day itself the agenda", () => {
    const m = meeting();
    expect(windowMessage(SUN_BEFORE, m)).toBeNull();
    expect(windowMessage(at("2026-12-27T18:30:00Z"), m)).toBe("roles_open"); // just after midnight on Monday in India
    expect(windowMessage(MON, m)).toBe("roles_open");
    expect(windowMessage(TUE, m)).toBe("roles_open");
    expect(windowMessage(WED, m)).toBe("still_open");
    expect(windowMessage(THU, m)).toBe("still_open");
    expect(windowMessage(FRI, m)).toBe("details");
    expect(windowMessage(SAT, m)).toBe("final_agenda");
    expect(windowMessage(at("2027-01-03T03:00:00Z"), m)).toBe("final_agenda");
  });
});

describe("never twice", () => {
  const log = (personId: string, status: WeeklyLogRow["status"], message: WeeklyLogRow["message"] = "roles_open"): WeeklyLogRow => ({ meetingId: "m106", message, personId, status });

  it("scenario 2: a second run the same day sends nobody a second copy", () => {
    expect(due(input(MON, { log: [log("asha", "sent"), log("ravi", "sent")] }))).toEqual([]);
  });

  it("a row still being sent (a run that stopped half way) is never sent again", () => {
    expect(due(input(MON, { log: [log("asha", "sending")] }))).toEqual(["ravi"]);
  });

  it("a failed send is due again on the next run, also the next day while Roles open is still the message", () => {
    expect(due(input(MON, { log: [log("asha", "sent"), log("ravi", "failed")] }))).toEqual(["ravi"]);
    expect(due(input(TUE, { log: [log("asha", "sent"), log("ravi", "failed")] }))).toEqual(["ravi"]);
    expect(planWeekly(input(WED, { log: [log("asha", "sent"), log("ravi", "failed")] })).message).toBe("still_open");
  });

  it("the log of another meeting or message does not count", () => {
    expect(due(input(MON, { log: [{ ...log("asha", "sent"), meetingId: "m105" }, log("ravi", "sent", "final_agenda")] }))).toEqual(["asha", "ravi"]);
  });
});

describe("Still open (Wednesday)", () => {
  it("scenario 3: Asha holds Timer and gets no Still open; Ravi, with no role, does", () => {
    const plan = planWeekly(input(WED));
    expect(plan.message).toBe("still_open");
    expect(plan.due.map((d) => d.personId)).toEqual(["ravi"]);
  });

  it("any role counts, a Table Topics Speaker slot too", () => {
    expect(due(input(WED, { slots: [slot("s1", "Table Topics Speaker 1", "ravi"), slot("s2", "Timer")] }))).toEqual(["asha"]);
  });

  it("is skipped when no main role is open (an open extra role does not count)", () => {
    const plan = planWeekly(input(WED, { slots: [slot("s1", "Timer", "asha"), slot("s4", "Listener"), slot("s5", "Quiz Master")] }));
    expect(plan).toMatchObject({ message: "still_open", due: [], skipped: "no_open_main_role" });
  });
});

describe("Add your speech details (Friday)", () => {
  it("scenario 4: Ravi is Prepared Speaker 1 with no title and gets it; Asha (Timer) does not", () => {
    const plan = planWeekly(input(FRI, { slots: [slot("s1", "Timer", "asha"), slot("s2", "Prepared Speaker 1", "ravi")] }));
    expect(plan.message).toBe("details");
    expect(plan.due).toEqual([{ message: "details", personId: "ravi" }]);
  });

  it("a speaker with a title, a Toastmaster of the Day with a theme and a Grammarian with a word are done", () => {
    const slots = [
      slot("s1", "Prepared Speaker 1", "ravi", { details: { ...EMPTY_DETAILS, speechTitle: "A Quiet Lake" } }),
      slot("s2", "Toastmaster of the Day", "asha", { details: { ...EMPTY_DETAILS, theme: "Courage" } }),
    ];
    expect(due(input(FRI, { slots }))).toEqual([]);
    expect(due(input(FRI, { slots: [slot("s3", "Grammarian", "asha", { details: { ...EMPTY_DETAILS, word: "Brave" } })] }))).toEqual([]);
  });

  it("a Toastmaster of the Day without a theme, a Grammarian without a word and an Ice Breaker without a title are asked", () => {
    expect(due(input(FRI, { slots: [slot("s2", "Toastmaster of the Day", "asha")] }))).toEqual(["asha"]);
    expect(due(input(FRI, { slots: [slot("s3", "Grammarian", "ravi")] }))).toEqual(["ravi"]);
    expect(due(input(FRI, { slots: [slot("s4", "Ice Breaker Speech 2", "ravi")] }))).toEqual(["ravi"]);
  });

  it("names what is missing for a slot", () => {
    expect(missingDetails(slot("x", "Prepared Speaker 1", "ravi"))).toBe("speech title");
    expect(missingDetails(slot("x", "TMOD", "ravi"))).toBe("theme");
    expect(missingDetails(slot("x", "Grammarian", "ravi"))).toBe("word of the day");
    expect(missingDetails(slot("x", "Timer", "ravi"))).toBeNull();
  });

  it("a guest typed by an admin is never emailed", () => {
    expect(due(input(FRI, { slots: [slot("s2", "Prepared Speaker 1", null, { guest: true, holderName: "Guest" })] }))).toEqual([]);
  });
});

describe("the final agenda (Saturday)", () => {
  it("goes to every member with an email", () => {
    const plan = planWeekly(input(SAT));
    expect(plan.message).toBe("final_agenda");
    expect(plan.due.map((d) => d.personId)).toEqual(["asha", "ravi"]);
  });
});

describe("a member who stopped the emails", () => {
  it("scenario 5: Ravi clicked Stop these emails and gets none of them", () => {
    const people = PEOPLE.map((p) => (p.id === "ravi" ? { ...p, weeklyEmails: false } : p));
    const slots = [slot("s1", "Timer", "asha"), slot("s2", "Prepared Speaker 1", "ravi"), slot("s3", "General Evaluator")];
    for (const now of [MON, WED, FRI, SAT]) expect(due(input(now, { people, slots }))).not.toContain("ravi");
    expect(due(input(MON, { people, slots }))).toEqual(["asha"]);
  });
});
