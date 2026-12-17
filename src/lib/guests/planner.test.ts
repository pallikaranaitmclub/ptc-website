/**
 * The guest email planner (spec "Guest invites and follow-up", scenarios 1
 * to 4 and 6): which emails today's 6:30 PM run sends. Pure; "now" is
 * passed in. Invented names and example.com emails.
 */
import { describe, expect, it } from "vitest";
import { planGuestEmails, type GuestJobRegistration, type GuestLogRow } from "./planner";

// Sunday 3 Jan 2027 is the visit. Runs happen at 13:00 UTC (6:30 PM India time).
const at = (ymd: string) => new Date(`${ymd}T13:00:00Z`);
const START = "4:00 PM";

const priya = (over: Partial<GuestJobRegistration> = {}): GuestJobRegistration => ({
  id: "r-priya",
  fullName: "Priya Testguest",
  email: "priya.test@example.com",
  visitDate: "2027-01-03",
  stage: "registered",
  cameOn: null,
  optedIn: true,
  token: "a".repeat(64),
  ...over,
});

const plan = (now: Date, regs: GuestJobRegistration[], log: GuestLogRow[] = []) =>
  planGuestEmails({ now, startTime: START, registrations: regs, log }).map((d) => `${d.registrationId}:${d.message}${d.retry ? ":retry" : ""}`);

describe("planGuestEmails", () => {
  it("scenario 1: the next run after registering sends the welcome, once", () => {
    expect(plan(at("2026-12-29"), [priya()])).toEqual(["r-priya:welcome"]);
    const sent: GuestLogRow[] = [{ registrationId: "r-priya", message: "welcome", status: "sent" }];
    expect(plan(at("2026-12-30"), [priya()], sent)).toEqual([]);
  });

  it("scenario 2: the day before the visit sends the reminder; a guest with no email gets nothing", () => {
    const sent: GuestLogRow[] = [{ registrationId: "r-priya", message: "welcome", status: "sent" }];
    expect(plan(at("2027-01-02"), [priya(), priya({ id: "r-ravi", email: null }), priya({ id: "r-blank", email: "  " })], sent)).toEqual([
      "r-priya:reminder",
    ]);
  });

  it("registered the day before: the welcome goes alone (it says tomorrow), no second email that evening", () => {
    expect(plan(at("2027-01-02"), [priya()])).toEqual(["r-priya:welcome"]);
  });

  it("the welcome went at once today (the form sends it): no reminder the same evening, also while it is still sending", () => {
    // registered Saturday morning for Sunday: the 6:30 PM run sends nothing more
    const sentToday: GuestLogRow[] = [{ registrationId: "r-priya", message: "welcome", status: "sent", updatedAt: "2027-01-02T04:00:00Z" }];
    expect(plan(at("2027-01-02"), [priya()], sentToday)).toEqual([]);
    const sending: GuestLogRow[] = [{ registrationId: "r-priya", message: "welcome", status: "sending", updatedAt: "2027-01-02T12:59:00Z" }];
    expect(plan(at("2027-01-02"), [priya()], sending)).toEqual([]);
    // sent on an earlier day: the reminder goes
    const sentBefore: GuestLogRow[] = [{ registrationId: "r-priya", message: "welcome", status: "sent", updatedAt: "2026-12-29T13:00:00Z" }];
    expect(plan(at("2027-01-02"), [priya()], sentBefore)).toEqual(["r-priya:reminder"]);
  });

  it("nothing for the visit once it has started (the run on the day is after the meeting)", () => {
    expect(plan(at("2027-01-03"), [priya()])).toEqual([]);
    expect(plan(new Date("2027-01-03T02:00:00Z"), [priya()], [{ registrationId: "r-priya", message: "welcome", status: "sent" }])).toEqual(["r-priya:reminder"]);
  });

  it("scenario 3: marked Came, the next day the thank-you goes only with the opt-in", () => {
    const came = { stage: "came" as const, cameOn: "2027-01-03" };
    expect(plan(at("2027-01-04"), [priya(came), priya({ ...came, id: "r-meena", optedIn: false })])).toEqual(["r-priya:thank_you"]);
    expect(plan(at("2027-01-04"), [priya()])).toEqual([]);
  });

  it("a Came marked late still gets the thank-you within six days of the visit, not after", () => {
    const came = { stage: "came" as const, cameOn: "2027-01-03" };
    const nudged: GuestLogRow[] = [{ registrationId: "r-priya", message: "come_again", status: "sent", updatedAt: "2027-01-07T13:00:00Z" }];
    expect(plan(at("2027-01-09"), [priya(came)], nudged)).toEqual(["r-priya:thank_you"]);
    expect(plan(at("2027-01-10"), [priya(came)], nudged)).toEqual([]);
  });

  it("scenario 4: Thursday to Saturday after a Sunday visit (days 4 to 6), came and not joined and opted in: the nudge for this Sunday", () => {
    const came = { stage: "came" as const, cameOn: "2027-01-03" };
    const thanked: GuestLogRow[] = [{ registrationId: "r-priya", message: "thank_you", status: "sent", updatedAt: "2027-01-04T13:00:00Z" }];
    // Wednesday (day 3): too early
    expect(plan(at("2027-01-06"), [priya(came)], thanked)).toEqual([]);
    // Thursday (day 4): the nudge
    expect(plan(at("2027-01-07"), [priya(came)], thanked)).toEqual(["r-priya:come_again"]);
    expect(plan(at("2027-01-07"), [priya({ ...came, stage: "joined" })], thanked)).toEqual([]);
    expect(plan(at("2027-01-07"), [priya({ ...came, stage: "came_again" })], thanked)).toEqual([]);
    expect(plan(at("2027-01-07"), [priya({ ...came, stage: "registered" })], thanked)).toEqual([]);
    expect(plan(at("2027-01-07"), [priya({ ...came, optedIn: false })])).toEqual([]);
    expect(plan(at("2027-01-07"), [priya({ ...came, stopped: true })], thanked)).toEqual([]);
    // a missed run is caught up to Saturday (day 6), never on or after the Sunday
    expect(plan(at("2027-01-09"), [priya(came)], thanked)).toEqual(["r-priya:come_again"]);
    expect(plan(at("2027-01-10"), [priya(came)], thanked)).toEqual([]);
  });

  it("a Came marked late: the thank-you goes alone that evening, the nudge the next evening", () => {
    const came = { stage: "came" as const, cameOn: "2027-01-03" };
    expect(plan(at("2027-01-07"), [priya(came)])).toEqual(["r-priya:thank_you"]);
    const thankedToday: GuestLogRow[] = [{ registrationId: "r-priya", message: "thank_you", status: "sent", updatedAt: "2027-01-07T12:00:00Z" }];
    expect(plan(at("2027-01-07"), [priya(came)], thankedToday)).toEqual([]);
    const thankedYesterday: GuestLogRow[] = [{ registrationId: "r-priya", message: "thank_you", status: "sent", updatedAt: "2027-01-07T13:00:00Z" }];
    expect(plan(at("2027-01-08"), [priya(came)], thankedYesterday)).toEqual(["r-priya:come_again"]);
  });

  it("a joined guest gets no thank-you either", () => {
    expect(plan(at("2027-01-04"), [priya({ stage: "joined", cameOn: "2027-01-03" })])).toEqual([]);
  });

  it("scenario 6: a stopped registration gets nothing", () => {
    expect(plan(at("2026-12-29"), [priya({ stopped: true })])).toEqual([]);
  });

  it("a failed send is retried while it still matters; a sent or fresh sending row is never", () => {
    const now = at("2026-12-30");
    const failed: GuestLogRow[] = [{ registrationId: "r-priya", message: "welcome", status: "failed" }];
    expect(plan(now, [priya()], failed)).toEqual(["r-priya:welcome:retry"]);
    const fresh: GuestLogRow[] = [{ registrationId: "r-priya", message: "welcome", status: "sending", updatedAt: new Date(now.getTime() - 60_000).toISOString() }];
    expect(plan(now, [priya()], fresh)).toEqual([]);
    const stale: GuestLogRow[] = [{ registrationId: "r-priya", message: "welcome", status: "sending", updatedAt: new Date(now.getTime() - 16 * 60_000).toISOString() }];
    expect(plan(now, [priya()], stale)).toEqual(["r-priya:welcome:retry"]);
    // after the visit a failed welcome no longer matters
    expect(plan(at("2027-01-04"), [priya()], failed)).toEqual([]);
  });
});
