/**
 * The daily weekly-email job (spec "Weekly announcement cycle", scenarios 2,
 * 6 and 7 and the setup rules) on the fake store, with a fake mail transport:
 * no email ever leaves the machine. Invented names and example.com addresses.
 */
import { describe, expect, it, vi } from "vitest";
import { FakeStore, type FakeMeetingRow, type FakePersonRow, type FakeRoleSlotRow } from "@/lib/forms/backend/fake";
import type { MailMessage, MailTransport } from "@/lib/forms/mail";
import { FakeWeeklyStore } from "./fake-store";
import { runWeeklyJob, sendErrorCode, type WeeklyJobDeps } from "./job";

const MON = new Date("2026-12-28T13:00:00Z");
const MEETING_ID = "00000000-0000-4000-8000-000000000106";
const TOKENS = { asha: "a".repeat(64), ravi: "b".repeat(64), kavi: "c".repeat(64) };

const person = (id: string, full_name: string, email: string | null, over: Partial<FakePersonRow> = {}): FakePersonRow => ({
  id,
  full_name,
  bio: null,
  photo_path: null,
  phone: null,
  email,
  consent_profile: false,
  consent_photo: false,
  consent_phone: false,
  consent_email: false,
  kind: "member",
  ...over,
});

const meetings: FakeMeetingRow[] = [
  { id: MEETING_ID, number: 106, title: "Meeting #106", theme: null, starts_at: "2027-01-03T10:30:00.000Z", ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: [], role_booking: "site" },
  { id: "00000000-0000-4000-8000-000000000105", number: 105, title: "Meeting #105", theme: null, starts_at: "2026-12-31T10:30:00.000Z", ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: [], role_booking: "t360" },
];
const slots: FakeRoleSlotRow[] = [
  { id: "00000000-0000-4000-8000-0000000001a1", meeting_id: MEETING_ID, role_name: "Timer", person_id: "asha", guest_name: null },
  { id: "00000000-0000-4000-8000-0000000001a2", meeting_id: MEETING_ID, role_name: "Toastmaster of the Day", person_id: null, guest_name: null },
];

function setup(over: { on?: boolean; people?: FakePersonRow[] } = {}) {
  const store = new FakeStore(null, {
    meetings,
    meeting_role_slots: slots,
    people: over.people ?? [
      person("asha", "Asha Testmember", "asha.test@example.com"),
      person("ravi", "Ravi Testmember", "ravi.test@example.com"),
      person("kavi", "Kavi Alumnus", "kavi.test@example.com", { kind: "alumni" }),
    ],
    email_tokens: Object.entries(TOKENS).map(([person_id, token]) => ({ person_id, token })),
    site_settings: over.on === false ? [] : [{ key: "weekly.emails_on", value: true, is_public: false }],
  });
  return store;
}

/** A transport that keeps what it sends and fails for the addresses given. */
function transport(failFor: string[] = [], error: Error = new Error("Resend answered 500")) {
  const sent: MailMessage[] = [];
  const mail: MailTransport = {
    async send(m) {
      if (failFor.includes(m.to)) throw error;
      sent.push(m);
    },
  };
  return { sent, mail };
}

function deps(store: FakeStore, mail: MailTransport | null, over: Partial<WeeklyJobDeps> = {}): WeeklyJobDeps {
  return {
    now: MON,
    store: new FakeWeeklyStore(store, () => MON),
    mail,
    from: "Club Test <weekly@example.com>",
    siteUrl: "https://club.example.com",
    venue: "Little Test Hall, Pallikaranai",
    log: vi.fn(),
    pauseMs: 0,
    ...over,
  };
}

describe("the weekly job", () => {
  it("scenario 1: on Monday it sends Roles open to each member with an email, with their own stop link", async () => {
    const store = setup();
    const { sent, mail } = transport();
    const run = await runWeeklyJob(deps(store, mail));
    expect(run).toEqual({ outcome: "ok", meetingNumber: 106, message: "roles_open", sent: 2, failed: 0, codes: [] });
    expect(sent.map((m) => [m.to, m.subject])).toEqual([
      ["asha.test@example.com", "Roles open for Meeting #106"],
      ["ravi.test@example.com", "Roles open for Meeting #106"],
    ]);
    expect(sent[0].from).toBe("Club Test <weekly@example.com>");
    expect(sent[0].text).toContain(`https://club.example.com/emails/stop/${TOKENS.asha}`);
    expect(sent[1].text).toContain(`https://club.example.com/emails/stop/${TOKENS.ravi}`);
    expect(store.state.weekly_email_log.map((l) => [l.person_id, l.status])).toEqual([
      ["asha", "sent"],
      ["ravi", "sent"],
    ]);
    expect(store.state.weekly_email_runs).toHaveLength(1);
  });

  it("scenario 2: a second run the same day sends nobody a second copy", async () => {
    const store = setup();
    const { sent, mail } = transport();
    await runWeeklyJob(deps(store, mail));
    const again = await runWeeklyJob(deps(store, mail));
    expect(again).toMatchObject({ outcome: "nothing_due", sent: 0 });
    expect(sent).toHaveLength(2);
  });

  it("scenario 6: with the master switch off nothing is sent and the run is recorded as off", async () => {
    const store = setup({ on: false });
    const { sent, mail } = transport();
    const run = await runWeeklyJob(deps(store, mail));
    expect(run.outcome).toBe("off");
    expect(sent).toHaveLength(0);
    expect(store.state.weekly_email_log).toHaveLength(0);
    expect(store.state.weekly_email_runs.map((r) => r.outcome)).toEqual(["off"]);
  });

  it("scenario 7: when Resend fails for one member the others still get theirs, and the next run retries that one", async () => {
    const store = setup();
    const first = transport(["ravi.test@example.com"]);
    const run = await runWeeklyJob(deps(store, first.mail));
    expect(run).toEqual({ outcome: "some_failed", meetingNumber: 106, message: "roles_open", sent: 1, failed: 1, codes: ["resend_500"] });
    expect(first.sent.map((m) => m.to)).toEqual(["asha.test@example.com"]);
    expect(store.state.weekly_email_log.find((l) => l.person_id === "ravi")).toMatchObject({ status: "failed", error_code: "resend_500", attempts: 1 });

    const second = transport();
    const retry = await runWeeklyJob(deps(store, second.mail));
    expect(retry).toMatchObject({ outcome: "ok", sent: 1, failed: 0 });
    expect(second.sent.map((m) => m.to)).toEqual(["ravi.test@example.com"]);
    expect(store.state.weekly_email_log.find((l) => l.person_id === "ravi")).toMatchObject({ status: "sent", error_code: null, attempts: 2 });
  });

  it("missing mail settings or site address: records not_configured and reads nothing", async () => {
    for (const over of [{ mail: null }, { from: null }, { siteUrl: null }] as const) {
      const store = setup();
      const d = deps(store, transport().mail, over);
      const state = vi.spyOn(d.store, "state");
      const run = await runWeeklyJob(d);
      expect(run.outcome).toBe("not_configured");
      expect(state).not.toHaveBeenCalled();
      expect(store.state.weekly_email_runs.map((r) => r.outcome)).toEqual(["not_configured"]);
    }
  });

  it("a meeting booked in T360 only: nothing is due", async () => {
    const store = setup();
    store.state.meetings = [meetings[1]];
    const { sent, mail } = transport();
    expect((await runWeeklyJob(deps(store, mail))).outcome).toBe("nothing_due");
    expect(sent).toHaveLength(0);
  });

  it("the database cannot be read: the run fails with a code and sends nothing", async () => {
    const store = setup();
    const d = deps(store, transport().mail);
    vi.spyOn(d.store, "state").mockRejectedValue(new Error("boom asha.test@example.com"));
    const run = await runWeeklyJob(d);
    expect(run).toMatchObject({ outcome: "failed", sent: 0, codes: ["state_failed"] });
  });

  it("runs and logs hold counts and codes only, never names or emails", async () => {
    const store = setup();
    const d = deps(store, transport(["ravi.test@example.com"]).mail);
    await runWeeklyJob(d);
    const logged = JSON.stringify((d.log as ReturnType<typeof vi.fn>).mock.calls);
    const runs = JSON.stringify(store.state.weekly_email_runs);
    for (const text of [logged, runs]) {
      expect(text).not.toMatch(/@|Asha|Ravi|asha|ravi/);
    }
    expect(logged).toContain("some_failed");
  });

  it("waits between sends (Resend allows a few a second)", async () => {
    const store = setup();
    const sleep = vi.fn(async () => {});
    await runWeeklyJob(deps(store, transport().mail, { pauseMs: 600, sleep }));
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(600);
  });
});

describe("the time budget and retries", () => {
  const MALA = person("mala", "Mala Testmember", "mala.test@example.com");

  /** A clock that moves only when an email is sent (each send takes `perSend` ms). */
  function slowTransport(perSend: number) {
    let t = 0;
    const sent: MailMessage[] = [];
    const mail: MailTransport = {
      async send(m) {
        t += perSend;
        sent.push(m);
      },
    };
    return { sent, mail, clock: () => t };
  }

  it("stops starting new sends after the time budget, records the run with what it did, and leaves the rest unclaimed for the next run", async () => {
    const store = setup({ people: [person("asha", "Asha Testmember", "asha.test@example.com"), person("ravi", "Ravi Testmember", "ravi.test@example.com"), MALA] });
    const slow = slowTransport(25_000);
    const run = await runWeeklyJob(deps(store, slow.mail, { clock: slow.clock, budgetMs: 40_000 }));
    expect(run).toEqual({ outcome: "partial", meetingNumber: 106, message: "roles_open", sent: 2, failed: 0, codes: ["out_of_time"] });
    expect(slow.sent.map((m) => m.to)).toEqual(["asha.test@example.com", "ravi.test@example.com"]);
    expect(store.state.weekly_email_log.map((l) => [l.person_id, l.status])).toEqual([
      ["asha", "sent"],
      ["ravi", "sent"],
    ]); // Mala is not claimed, so nothing is stuck
    expect(store.state.weekly_email_runs.map((r) => [r.outcome, r.sent])).toEqual([["partial", 2]]);

    const next = transport();
    expect(await runWeeklyJob(deps(store, next.mail))).toMatchObject({ outcome: "ok", sent: 1 });
    expect(next.sent.map((m) => m.to)).toEqual(["mala.test@example.com"]);
  });

  it("claims one person at a time, just before their email", async () => {
    const store = setup();
    const d = deps(store, transport().mail);
    const claim = vi.spyOn(d.store, "claim");
    await runWeeklyJob(d);
    expect(claim.mock.calls.map((c) => c[2])).toEqual([["asha"], ["ravi"]]);
  });

  it("a row left sending for more than 15 minutes by a stopped run is sent again; a fresh one is not", async () => {
    const store = setup();
    const row = (person_id: string, updated_at: string) => ({ id: store.state.weekly_email_log.length + 1, meeting_id: MEETING_ID, message: "roles_open" as const, person_id, status: "sending" as const, error_code: null, attempts: 1, updated_at });
    store.state.weekly_email_log.push(row("asha", "2026-12-28T12:40:00.000Z"), row("ravi", "2026-12-28T12:55:00.000Z"));
    const { sent, mail } = transport();
    expect(await runWeeklyJob(deps(store, mail))).toMatchObject({ outcome: "ok", sent: 1 });
    expect(sent.map((m) => m.to)).toEqual(["asha.test@example.com"]);
    expect(store.state.weekly_email_log.find((l) => l.person_id === "asha")).toMatchObject({ status: "sent", attempts: 2 });
    expect(store.state.weekly_email_log.find((l) => l.person_id === "ravi")).toMatchObject({ status: "sending" });
  });

  it("scenario 7: a failed earlier message is retried by the next day's run next to that day's message", async () => {
    const store = setup();
    const first = transport(["ravi.test@example.com"]);
    await runWeeklyJob(deps(store, first.mail, { now: new Date("2026-12-29T13:00:00Z"), store: new FakeWeeklyStore(store, () => new Date("2026-12-29T13:00:00Z")) }));
    const WED = new Date("2026-12-30T13:00:00Z");
    const second = transport();
    const run = await runWeeklyJob(deps(store, second.mail, { now: WED, store: new FakeWeeklyStore(store, () => WED) }));
    expect(run).toEqual({ outcome: "ok", meetingNumber: 106, message: "still_open", sent: 2, failed: 0, codes: [] });
    expect(second.sent.map((m) => [m.to, m.subject])).toEqual([
      ["ravi.test@example.com", "Still open for Meeting #106"],
      ["ravi.test@example.com", "Roles open for Meeting #106"],
    ]);
    // Never a second copy: a third run sends nothing.
    const third = transport();
    expect(await runWeeklyJob(deps(store, third.mail, { now: WED, store: new FakeWeeklyStore(store, () => WED) }))).toMatchObject({ outcome: "nothing_due" });
    expect(third.sent).toHaveLength(0);
  });

  it("a final agenda sent on the meeting day itself says today, not tomorrow", async () => {
    const store = setup();
    const SUN = new Date("2027-01-03T03:00:00Z");
    const { sent, mail } = transport();
    await runWeeklyJob(deps(store, mail, { now: SUN, store: new FakeWeeklyStore(store, () => SUN) }));
    expect(sent.map((m) => m.subject)).toEqual(["Agenda for Meeting #106", "Agenda for Meeting #106"]);
    expect(sent[0].text).toContain("See you today at Meeting #106.");
  });

  it("plans every website meeting within 7 days: a special midweek meeting does not hide Sunday's Roles open", async () => {
    const store = setup();
    const SPECIAL = "00000000-0000-4000-8000-000000000150";
    store.state.meetings = [...meetings, { ...meetings[0], id: SPECIAL, number: 150, title: "Meeting #150", starts_at: "2026-12-31T10:30:00.000Z" }];
    store.state.meeting_role_slots = [...slots, { id: "00000000-0000-4000-8000-0000000001b1", meeting_id: SPECIAL, role_name: "General Evaluator", person_id: null, guest_name: null }];
    const { sent, mail } = transport();
    const run = await runWeeklyJob(deps(store, mail));
    expect(run).toMatchObject({ outcome: "ok", meetingNumber: 150, message: "still_open", sent: 4 });
    expect(sent.map((m) => [m.to, m.subject])).toEqual([
      ["asha.test@example.com", "Still open for Meeting #150"],
      ["ravi.test@example.com", "Still open for Meeting #150"],
      ["asha.test@example.com", "Roles open for Meeting #106"],
      ["ravi.test@example.com", "Roles open for Meeting #106"],
    ]);
  });
});

describe("send error codes", () => {
  it("are short codes from the error, never its text", () => {
    expect(sendErrorCode(new Error("Resend answered 429"))).toBe("resend_429");
    expect(sendErrorCode(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }))).toBe("timeout");
    expect(sendErrorCode(new Error("fetch failed for asha.test@example.com"))).toBe("network");
    expect(sendErrorCode("odd")).toBe("network");
  });
});
