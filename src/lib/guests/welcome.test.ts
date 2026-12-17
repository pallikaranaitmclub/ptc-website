/**
 * The welcome at once (spec "Guest invites and follow-up", scenario 1:
 * "Priya gets the welcome at once"): sent right after the guest form saves,
 * through the same send log as the daily run, so it never goes twice. The
 * daily run stays the fallback. Fake store and fake mail transport: no
 * email ever leaves the machine. Invented names and example.com addresses.
 */
import { describe, expect, it, vi } from "vitest";
import { FakeFormsBackend, FakeStore, type FakeGuestRow } from "@/lib/forms/backend/fake";
import type { MailMessage, MailTransport } from "@/lib/forms/mail";
import { FakeGuestStore } from "./fake-store";
import { runGuestJob } from "./job";
import type { GuestJobStore } from "./store";
import { sendWelcomeNow, type WelcomeDeps } from "./welcome";

// Saturday 2 Jan 2027, 10:00 AM India time; the visit is Sunday 3 Jan.
const SAT_MORNING = new Date("2027-01-02T04:30:00Z");
const SAT_EVENING = new Date("2027-01-02T13:00:00Z");
const TOKEN = "d".repeat(64);

const guest = (id: string, over: Partial<FakeGuestRow> = {}): FakeGuestRow => ({
  id,
  full_name: "Priya Testguest",
  phone: "+91 90000 00101",
  email: "priya.test@example.com",
  visit_date: "2027-01-03",
  heard_from: null,
  consent_at: "2027-01-02T04:30:00.000Z",
  alert_status: "sent",
  stage: "registered",
  email_opt_in_at: null,
  ...over,
});

function setup(over: { on?: boolean; guests?: FakeGuestRow[] } = {}) {
  return new FakeStore(null, {
    guest_registrations: over.guests ?? [guest("r-priya")],
    guest_email_tokens: [{ registration_id: "r-priya", token: TOKEN }],
    site_settings: over.on === false ? [] : [{ key: "guest.emails_on", value: true, is_public: false }],
  });
}

function transport(fail = false) {
  const sent: MailMessage[] = [];
  const mail: MailTransport = {
    async send(m) {
      if (fail) throw new Error("Resend answered 503");
      sent.push(m);
    },
  };
  return { sent, mail };
}

const CLUB = {
  name: "Test Speakers Club",
  startTime: "4:00 PM",
  endTime: "6:00 PM",
  arriveBy: "3:45 PM",
  venueName: "Little Test Hall",
  address: "1 Test Street, Pallikaranai, Chennai 600100",
  mapUrl: "https://maps.example.com/test-hall",
  contactName: "Test Vpm",
  whatsappDigits: "919000000099",
};

function deps(store: FakeStore, mail: MailTransport | null, now = SAT_MORNING, over: Partial<WelcomeDeps> = {}): WelcomeDeps & { logs: string[]; store: GuestJobStore | null } {
  const logs: string[] = [];
  return {
    now,
    store: new FakeGuestStore(store, () => now),
    mail,
    from: "Club Test <weekly@example.com>",
    siteUrl: "https://club.example.com",
    club: async () => CLUB,
    log: (_level, event, fields) => logs.push(JSON.stringify({ event, ...fields })),
    logs,
    ...over,
  };
}

describe("the welcome at once", () => {
  it("scenario 1: goes right after registering, with the guest's own stop link, and is in the send log", async () => {
    const store = setup();
    const { sent, mail } = transport();
    expect(await sendWelcomeNow(deps(store, mail), "r-priya")).toBe("sent");
    expect(sent.map((m) => [m.to, m.subject])).toEqual([["priya.test@example.com", "See you tomorrow at Test Speakers Club"]]);
    expect(sent[0].from).toBe("Club Test <weekly@example.com>");
    expect(sent[0].text).toContain(`https://club.example.com/emails/guest-stop/${TOKEN}`);
    expect(store.state.guest_email_log.map((l) => [l.registration_id, l.message, l.status])).toEqual([["r-priya", "welcome", "sent"]]);
  });

  it("never twice: a second call, and the 6:30 PM run that day, send nothing more (no reminder the same evening)", async () => {
    const store = setup();
    const { sent, mail } = transport();
    await sendWelcomeNow(deps(store, mail), "r-priya");
    expect(await sendWelcomeNow(deps(store, mail), "r-priya")).toBe("skipped");
    const run = await runGuestJob({ ...deps(store, mail, SAT_EVENING), store: new FakeGuestStore(store, () => SAT_EVENING), club: CLUB, pauseMs: 0 });
    expect(run.outcome).toBe("nothing_due");
    expect(sent).toHaveLength(1);
  });

  it("scenario 5: with the guest switch off nothing goes and nothing is claimed", async () => {
    const store = setup({ on: false });
    const { sent, mail } = transport();
    expect(await sendWelcomeNow(deps(store, mail), "r-priya")).toBe("off");
    expect(sent).toEqual([]);
    expect(store.state.guest_email_log).toEqual([]);
  });

  it("mail not configured: nothing is read or sent", async () => {
    const store = setup();
    const d = deps(store, null);
    const state = vi.spyOn(d.store!, "state");
    expect(await sendWelcomeNow(d, "r-priya")).toBe("not_configured");
    expect(await sendWelcomeNow({ ...deps(store, transport().mail), from: null }, "r-priya")).toBe("not_configured");
    expect(await sendWelcomeNow({ ...deps(store, transport().mail), store: null }, "r-priya")).toBe("not_configured");
    expect(state).not.toHaveBeenCalled();
    expect(store.state.guest_email_log).toEqual([]);
  });

  it("a stopped address, a missing registration or a visit already started gets nothing", async () => {
    const store = setup({ guests: [guest("r-priya", { emails_stopped_at: "2026-12-01T00:00:00.000Z" }), guest("r-late", { email: "late.test@example.com", visit_date: "2027-01-03" })] });
    const { sent, mail } = transport();
    expect(await sendWelcomeNow(deps(store, mail), "r-priya")).toBe("skipped");
    expect(await sendWelcomeNow(deps(store, mail), "r-nobody")).toBe("skipped");
    expect(await sendWelcomeNow(deps(store, mail, new Date("2027-01-03T11:00:00Z")), "r-late")).toBe("skipped");
    expect(sent).toEqual([]);
    expect(store.state.guest_email_log).toEqual([]);
  });

  it("a failed send is marked failed with a code only, and the daily run retries it", async () => {
    const store = setup();
    const d = deps(store, transport(true).mail, new Date("2026-12-29T04:30:00Z"));
    expect(await sendWelcomeNow(d, "r-priya")).toBe("failed");
    expect(store.state.guest_email_log[0]).toMatchObject({ message: "welcome", status: "failed", error_code: "resend_503" });
    expect(d.logs.join("\n")).toContain("resend_503");
    expect(d.logs.join("\n")).not.toMatch(/Priya|priya|example\.com|90000/);
    const { sent, mail } = transport();
    const evening = new Date("2026-12-29T13:00:00Z");
    const run = await runGuestJob({ ...deps(store, mail, evening), store: new FakeGuestStore(store, () => evening), club: CLUB, pauseMs: 0 });
    expect(run.sent).toBe(1);
    expect(sent[0].subject).toBe("See you on Sunday, 3 January 2027");
  });

  it("a failing door is caught and logged by code, never thrown", async () => {
    const store = setup();
    const d = deps(store, transport().mail);
    vi.spyOn(d.store!, "state").mockRejectedValue(Object.assign(new Error("x"), { code: "unavailable" }));
    expect(await sendWelcomeNow(d, "r-priya")).toBe("failed");
    expect(d.logs.join("\n")).toContain("unavailable");
  });

  it("works with a registration the guest form just saved (stop token made by the store)", async () => {
    const store = setup({ guests: [] });
    const backend = new FakeFormsBackend({ store, gateSecret: "g", now: () => SAT_MORNING });
    const id = await backend.submitGuestRegistration({
      p_gate_secret: "g",
      p_ip_hash: "h".repeat(64),
      p_full_name: "Meena Testguest",
      p_phone: "+91 90000 00102",
      p_email: "meena.test@example.com",
      p_visit_date: "2027-01-03",
      p_heard_from: null,
      p_consent: true,
    });
    const { sent, mail } = transport();
    expect(await sendWelcomeNow(deps(store, mail), id)).toBe("sent");
    expect(sent[0].to).toBe("meena.test@example.com");
    expect(sent[0].text).toMatch(/\/emails\/guest-stop\/[0-9a-f]{64}/);
  });
});
