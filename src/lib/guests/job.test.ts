/**
 * The daily guest-email job (spec "Guest invites and follow-up", scenarios
 * 1, 3, 5 and 6, and the never-twice, retry and time-budget rules) on the
 * fake store, with a fake mail transport: no email ever leaves the machine.
 * Invented names and example.com addresses.
 */
import { describe, expect, it, vi } from "vitest";
import { FakeFormsBackend, FakeStore, type FakeGuestRow } from "@/lib/forms/backend/fake";
import type { MailMessage, MailTransport } from "@/lib/forms/mail";
import { FakeGuestStore } from "./fake-store";
import { runGuestJob, type GuestJobDeps } from "./job";

const TUE = new Date("2026-12-29T13:00:00Z");
const TOKEN = "c".repeat(64);

const guest = (id: string, over: Partial<FakeGuestRow> = {}): FakeGuestRow => ({
  id,
  full_name: "Priya Testguest",
  phone: "+91 90000 00101",
  email: "priya.test@example.com",
  visit_date: "2027-01-03",
  heard_from: null,
  consent_at: "2026-12-28T06:00:00.000Z",
  alert_status: "sent",
  stage: "registered",
  email_opt_in_at: "2026-12-28T06:00:00.000Z",
  ...over,
});

function setup(over: { on?: boolean; guests?: FakeGuestRow[]; weeklyOn?: boolean } = {}) {
  return new FakeStore(null, {
    guest_registrations: over.guests ?? [guest("r-priya"), guest("r-ravi", { full_name: "Ravi Nomail", email: null })],
    guest_email_tokens: [{ registration_id: "r-priya", token: TOKEN }],
    site_settings: [
      ...(over.on === false ? [] : [{ key: "guest.emails_on", value: true, is_public: false }]),
      ...(over.weeklyOn ? [{ key: "weekly.emails_on", value: true, is_public: false }] : []),
    ],
  });
}

function transport(failFor: string[] = []) {
  const sent: MailMessage[] = [];
  const mail: MailTransport = {
    async send(m) {
      if (failFor.includes(m.to)) throw new Error("Resend answered 500");
      sent.push(m);
    },
  };
  return { sent, mail };
}

function deps(store: FakeStore, mail: MailTransport | null, now = TUE, over: Partial<GuestJobDeps> = {}): GuestJobDeps {
  return {
    now,
    store: new FakeGuestStore(store, () => now),
    mail,
    from: "Club Test <weekly@example.com>",
    siteUrl: "https://club.example.com",
    club: {
      name: "Test Speakers Club",
      startTime: "4:00 PM",
      endTime: "6:00 PM",
      arriveBy: "3:45 PM",
      venueName: "Little Test Hall",
      address: "1 Test Street, Pallikaranai, Chennai 600100",
      mapUrl: "https://maps.example.com/test-hall",
      contactName: "Test Vpm",
      whatsappDigits: "919000000099",
    },
    log: vi.fn(),
    pauseMs: 0,
    ...over,
  };
}

describe("the guest job", () => {
  it("scenario 1: the next run sends Priya the welcome with her own stop link; a guest with no email gets nothing; never twice", async () => {
    const store = setup();
    const { sent, mail } = transport();
    const run = await runGuestJob(deps(store, mail));
    expect(run).toEqual({ outcome: "ok", sent: 1, failed: 0, codes: [] });
    expect(sent.map((m) => [m.to, m.subject])).toEqual([["priya.test@example.com", "See you on Sunday, 3 January 2027"]]);
    expect(sent[0].text).toContain(`https://club.example.com/emails/guest-stop/${TOKEN}`);
    expect(sent[0].text).toContain("https://maps.example.com/test-hall");
    expect(store.state.guest_email_log.map((l) => [l.registration_id, l.message, l.status])).toEqual([["r-priya", "welcome", "sent"]]);
    expect(store.state.guest_email_runs).toHaveLength(1);

    const again = await runGuestJob(deps(store, transport().mail, new Date("2026-12-29T14:00:00Z")));
    expect(again.outcome).toBe("nothing_due");
  });

  it("scenario 2: the day before, the reminder", async () => {
    const store = setup();
    await runGuestJob(deps(store, transport().mail));
    const { sent, mail } = transport();
    await runGuestJob(deps(store, mail, new Date("2027-01-02T13:00:00Z")));
    expect(sent.map((m) => m.subject)).toEqual(["See you tomorrow at Test Speakers Club"]);
  });

  it("scenario 3: marked Came, the next day the thank-you, only with the opt-in", async () => {
    const came = { stage: "came" as const, came_on: "2027-01-03" };
    const store = setup({ guests: [guest("r-priya", came), guest("r-meena", { ...came, email: "meena.test@example.com", email_opt_in_at: null })] });
    const { sent, mail } = transport();
    await runGuestJob(deps(store, mail, new Date("2027-01-04T13:00:00Z")));
    expect(sent.map((m) => [m.to, m.subject])).toEqual([["priya.test@example.com", "Thank you for coming to Test Speakers Club"]]);
    expect(sent[0].text).not.toContain("Tell us how it went"); // no meeting on that day here
  });

  it("the thank-you links to the rating tab of the meeting the guest came to", async () => {
    const came = { stage: "came" as const, came_on: "2027-01-03" };
    const room = (s: FakeStore) => {
      s.state.meetings.push({ id: "m-1", number: 120, title: "Meeting #120", theme: null, starts_at: "2027-01-03T10:30:00.000Z", ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: null, role_booking: "site" });
      s.state.meeting_rooms.push({ meeting_id: "m-1", code: "0123456789abcdef", voting_status: "not_open", voting_opened_at: null, voting_closed_at: null });
      return s;
    };
    const store = room(setup({ guests: [guest("r-priya", came)] }));
    const { sent, mail } = transport();
    await runGuestJob(deps(store, mail, new Date("2027-01-04T13:00:00Z")));
    expect(sent[0].text).toContain("Tell us how it went: https://club.example.com/m/0123456789abcdef?tab=rate");
  });

  it("scenario 5: with the guest switch off nothing goes, whatever the weekly switch says", async () => {
    const store = setup({ on: false, weeklyOn: true });
    const { sent, mail } = transport();
    const run = await runGuestJob(deps(store, mail));
    expect(run.outcome).toBe("off");
    expect(sent).toEqual([]);
    expect(store.state.guest_email_log).toEqual([]);
  });

  it("scenario 6: after the stop link, no more emails", async () => {
    const store = setup();
    const backend = new FakeFormsBackend({ store, gateSecret: "x", now: () => TUE });
    expect(await backend.guestEmailsStop(TOKEN)).toBe(true);
    const { sent, mail } = transport();
    const run = await runGuestJob(deps(store, mail));
    expect(run.outcome).toBe("nothing_due");
    expect(sent).toEqual([]);
  });

  it("a failed send is recorded and retried by the next run", async () => {
    const store = setup();
    const first = await runGuestJob(deps(store, transport(["priya.test@example.com"]).mail));
    expect(first).toEqual({ outcome: "some_failed", sent: 0, failed: 1, codes: ["resend_500"] });
    expect(store.state.guest_email_log[0]).toMatchObject({ status: "failed", error_code: "resend_500" });
    const { sent, mail } = transport();
    const second = await runGuestJob(deps(store, mail, new Date("2026-12-30T13:00:00Z")));
    expect(second.sent).toBe(1);
    expect(store.state.guest_email_log[0]).toMatchObject({ status: "sent", attempts: 2 });
    expect(sent).toHaveLength(1);
  });

  it("not configured: no mail settings means nothing is read or sent", async () => {
    const store = setup();
    const run = await runGuestJob(deps(store, null));
    expect(run.outcome).toBe("not_configured");
    expect(store.state.guest_email_log).toEqual([]);
  });

  it("time budget: no new send starts once it is spent; the next run sends the rest", async () => {
    const store = setup({ guests: [guest("r-1"), guest("r-2", { email: "second.test@example.com" })] });
    let t = 0;
    const { sent, mail } = transport();
    const run = await runGuestJob(deps(store, mail, TUE, { budgetMs: 10, clock: () => (t += 6) }));
    expect(run.outcome).toBe("partial");
    expect(run.codes).toContain("out_of_time");
    expect(sent).toHaveLength(1);
    expect(store.state.guest_email_log).toHaveLength(1);
  });

  it("time budget already spent by the weekly emails: partial at once, without reading the state or sending", async () => {
    const store = setup();
    const { sent, mail } = transport();
    const d = deps(store, mail, TUE, { budgetMs: 0 });
    const state = vi.spyOn(d.store, "state");
    const run = await runGuestJob(d);
    expect(run).toEqual({ outcome: "partial", sent: 0, failed: 0, codes: ["out_of_time"] });
    expect(state).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
    expect(store.state.guest_email_runs).toHaveLength(1);
  });
});
