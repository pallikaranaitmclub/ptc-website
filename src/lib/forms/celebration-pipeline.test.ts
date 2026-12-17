import { describe, expect, it, vi } from "vitest";
import { FakeFormsBackend, FakeMailTransport, FakeStore, type FakeMeetingRow } from "./backend/fake";
import type { DoorsBackend } from "./backend/types";
import { CELEBRATION_MESSAGES } from "./celebration-fields";
import { runGuestbookEntry, runRsvp } from "./celebration-pipeline";
import type { FormsConfig } from "./config";
import { MESSAGES } from "./fields";
import { hashIp } from "./ip";
import type { FormLogger } from "./log";
import type { FormsRuntime, PipelineDeps } from "./pipeline";

const BEFORE = new Date("2026-12-02T05:30:00.000Z");
const DURING = new Date("2026-12-13T10:20:00.000Z"); // 3:50 PM India time: before 4:00 PM, after the 3:45 PM start
const IP = "203.0.113.9";
const SALT = "test-salt-not-real";
const GATE = "test-gate-secret-not-real";

const MEETING: FakeMeetingRow = {
  id: "00000000-0000-4000-8000-000000000100",
  number: 100,
  title: "100th Milestone Meeting",
  theme: null,
  starts_at: "2026-12-13T10:15:00.000Z", // 3:45 PM India time
  ends_at: "2026-12-13T12:30:00.000Z",
  status: "published",
  kind: "milestone",
  venue_override: null,
  agenda: [],
};

const config: FormsConfig = {
  backend: "fake",
  gateSecret: GATE,
  ipHashSalt: SALT,
  turnstileSecret: "1x0000000000000000000000000000000AA",
  supabase: null,
  mail: null,
  alertTo: "vpm-alerts@example.com",
  alertFrom: "website@example.com",
  fakeStoreFile: null,
  siteHostname: null,
};

function setup(options: { human?: boolean; now?: Date; backend?: DoorsBackend; mail?: "ok" | "fail" | "none" } = {}) {
  const store = new FakeStore(null, { meetings: [MEETING] });
  const verify = vi.fn(async () => options.human ?? true);
  const logs: string[] = [];
  const log: FormLogger = (_level, event, fields) => logs.push(JSON.stringify({ event, ...fields }));
  const runtime: FormsRuntime<DoorsBackend> = {
    ok: true,
    config,
    backend: options.backend ?? new FakeFormsBackend({ store, gateSecret: GATE, now: () => options.now ?? BEFORE }),
    mail: options.mail === "none" ? null : new FakeMailTransport(store, options.mail === "fail"),
    verifyTurnstile: verify,
  };
  const deps: PipelineDeps<DoorsBackend> = { runtime, ip: IP, now: options.now ?? BEFORE, log };
  return { store, verify, logs, deps };
}

const rsvp = {
  full_name: "Meena Test",
  phone: "+91 90000 00003",
  email: "meena@example.com",
  attendee_type: "guest",
  party_size: "3",
  consent: "yes",
  company: "",
  "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX",
};

describe("RSVP pipeline", () => {
  it("H3 saves one row with party size and type, hashes the IP, emails one alert", async () => {
    const { store, deps, verify, logs } = setup();
    const result = await runRsvp(rsvp, deps, 100);
    expect(result).toEqual({ status: "success", firstName: "Meena", partySize: 3 });
    expect(verify).toHaveBeenCalledWith("XXXX.DUMMY.TOKEN.XXXX", IP, "rsvp");
    expect(store.state.rsvps).toHaveLength(1);
    expect(store.state.rsvps[0]).toMatchObject({
      meeting_id: MEETING.id,
      full_name: "Meena Test",
      phone: "+91 90000 00003",
      email: "meena@example.com",
      attendee_type: "guest",
      party_size: 3,
    });
    expect(store.state.form_rate_limits).toEqual([{ form: "rsvp", ip_hash: hashIp(IP, SALT), created_at: BEFORE.toISOString() }]);
    expect(store.state.outbox).toHaveLength(1);
    const [mail] = store.state.outbox;
    expect(mail).toMatchObject({ from: "website@example.com", to: "vpm-alerts@example.com", subject: "New RSVP for meeting #100: Meena Test (3)" });
    for (const line of ["Name: Meena Test", "Phone: +91 90000 00003", "Email: meena@example.com", "Coming as: Guest", "People: 3"]) {
      expect(mail.text).toContain(line);
    }
    expect(JSON.stringify(store.state)).not.toContain(IP);
    expect(logs.join("\n")).not.toMatch(/Meena|90000|203\.0\.113|example\.com/);
  });

  it("H3b the alert keeps user text on one line, and a failed or missing mail still saves and says thanks", async () => {
    const one = setup();
    await runRsvp({ ...rsvp, full_name: "Meena\r\nBcc: x@example.com" }, one.deps, 100);
    expect(one.store.state.outbox[0].subject).not.toMatch(/[\r\n]/);
    for (const mail of ["fail", "none"] as const) {
      const { store, deps, logs } = setup({ mail });
      expect(await runRsvp(rsvp, deps, 100)).toEqual({ status: "success", firstName: "Meena", partySize: 3 });
      expect(store.state.rsvps).toHaveLength(1);
      expect(store.state.outbox).toHaveLength(0);
      expect(logs.join("\n")).toMatch(mail === "fail" ? /alert_failed/ : /alert_skipped/);
      expect(logs.join("\n")).not.toMatch(/Meena|90000|example\.com/);
    }
  });

  it("H3c refused RSVPs send no email", async () => {
    for (const [opts, raw] of [
      [{}, { ...rsvp, company: "Spam Corp" }],
      [{}, { ...rsvp, phone: "12" }],
      [{ human: false }, rsvp],
      [{ now: DURING }, rsvp],
    ] as const) {
      const { store, deps } = setup(opts);
      await runRsvp(raw, deps, 100);
      expect(store.state.outbox).toHaveLength(0);
    }
  });

  it("H4 validation errors save nothing", async () => {
    for (const bad of [{ full_name: "" }, { phone: "12345" }, { party_size: "11" }, { attendee_type: "" }, { consent: "" }]) {
      const { store, deps } = setup();
      const result = await runRsvp({ ...rsvp, ...bad }, deps, 100);
      expect(result.status).toBe("error");
      expect(result.status === "error" && Object.keys(result.fieldErrors)).toHaveLength(1);
      expect(store.state.rsvps).toHaveLength(0);
      expect(store.state.form_rate_limits).toHaveLength(0);
    }
  });

  it("H4 honeypot looks like success and saves nothing", async () => {
    const { store, deps, verify } = setup();
    const result = await runRsvp({ ...rsvp, company: "Spam Corp" }, deps, 100);
    expect(result).toMatchObject({ status: "success", firstName: "Meena" });
    expect(verify).toHaveBeenCalledOnce();
    expect(store.state.rsvps).toHaveLength(0);
    expect(store.state.form_rate_limits).toHaveLength(0);
  });

  it("H4 failing Turnstile shows the error and saves nothing", async () => {
    const { store, deps } = setup({ human: false });
    expect(await runRsvp(rsvp, deps, 100)).toEqual({ status: "error", message: MESSAGES.turnstile, fieldErrors: {} });
    expect(store.state.rsvps).toHaveLength(0);
  });

  it("H4 sixth RSVP from one IP within 10 minutes is refused", async () => {
    const { store, deps } = setup();
    for (let i = 0; i < 5; i++) expect((await runRsvp({ ...rsvp, full_name: `Guest ${i}` }, deps, 100)).status).toBe("success");
    expect(await runRsvp(rsvp, deps, 100)).toEqual({ status: "error", message: MESSAGES.rateLimited, fieldErrors: {} });
    expect(store.state.rsvps).toHaveLength(5);
  });

  it("H4 once the meeting has started, says RSVPs are closed and saves nothing", async () => {
    const { store, deps } = setup({ now: DURING });
    expect(await runRsvp(rsvp, deps, 100)).toEqual({ status: "error", message: CELEBRATION_MESSAGES.rsvpClosed, fieldErrors: {} });
    expect(CELEBRATION_MESSAGES.rsvpClosed).toBe("RSVPs for this meeting are now closed. You are still welcome to join us.");
    expect(store.state.rsvps).toHaveLength(0);
    expect(store.state.form_rate_limits).toHaveLength(0);
  });

  it("H4 RSVPs close at the meeting's own start, 3:45 PM India time: open at 3:44 PM, closed at 3:45 PM", async () => {
    const open = setup({ now: new Date("2026-12-13T10:14:00.000Z") });
    expect((await runRsvp(rsvp, open.deps, 100)).status).toBe("success");
    expect(open.store.state.rsvps).toHaveLength(1);

    const closed = setup({ now: new Date("2026-12-13T10:15:00.000Z") });
    expect(await runRsvp(rsvp, closed.deps, 100)).toEqual({ status: "error", message: CELEBRATION_MESSAGES.rsvpClosed, fieldErrors: {} });
    expect(closed.store.state.rsvps).toHaveLength(0);
  });

  it("an unknown meeting number is a server problem: generic message", async () => {
    const { store, deps } = setup();
    expect(await runRsvp(rsvp, deps, 999)).toEqual({ status: "error", message: MESSAGES.generic, fieldErrors: {} });
    expect(store.state.rsvps).toHaveLength(0);
  });

  it("missing settings fail closed", async () => {
    const { deps, verify } = setup();
    expect(await runRsvp(rsvp, { ...deps, runtime: { ok: false, missing: ["FORMS_GATE_SECRET"] } }, 100)).toEqual({
      status: "error",
      message: MESSAGES.generic,
      fieldErrors: {},
    });
    expect(verify).not.toHaveBeenCalled();
  });
});

const wish = {
  display_name: "Arul Test",
  relation: "Former member",
  message: "Congratulations!\nHere is to the next 100. 🎉",
  company: "",
  "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX",
};

describe("guestbook pipeline", () => {
  it("H5 saves the wish as pending and thanks the writer", async () => {
    const { store, deps, verify } = setup();
    expect(await runGuestbookEntry(wish, deps)).toEqual({ status: "success", firstName: "Arul" });
    expect(verify).toHaveBeenCalledWith("XXXX.DUMMY.TOKEN.XXXX", IP, "guestbook");
    expect(store.state.guestbook_entries).toHaveLength(1);
    expect(store.state.guestbook_entries[0]).toMatchObject({
      display_name: "Arul Test",
      relation: "Former member",
      message: wish.message,
      status: "pending",
    });
    expect(await new FakeFormsBackend({ store, gateSecret: GATE }).publicGuestbook(20, 0)).toEqual([]);
    expect(store.state.outbox).toHaveLength(0);
  });

  it("H5 refuses 301 characters and saves nothing", async () => {
    const { store, deps } = setup();
    expect(await runGuestbookEntry({ ...wish, message: "a".repeat(301) }, deps)).toEqual({
      status: "error",
      message: MESSAGES.fixErrors,
      fieldErrors: { message: CELEBRATION_MESSAGES.wishTooLong },
    });
    expect(store.state.guestbook_entries).toHaveLength(0);
  });

  it("H5 31st wish from one IP within 10 minutes is refused", async () => {
    const { store, deps } = setup();
    for (let i = 0; i < 30; i++) expect((await runGuestbookEntry({ ...wish, display_name: `Wisher ${i}` }, deps)).status).toBe("success");
    expect(await runGuestbookEntry(wish, deps)).toEqual({ status: "error", message: MESSAGES.rateLimited, fieldErrors: {} });
    expect(store.state.guestbook_entries).toHaveLength(30);
  });

  it("honeypot and failing Turnstile save nothing", async () => {
    const a = setup();
    expect((await runGuestbookEntry({ ...wish, company: "x" }, a.deps)).status).toBe("success");
    expect(a.store.state.guestbook_entries).toHaveLength(0);
    const b = setup({ human: false });
    expect(await runGuestbookEntry(wish, b.deps)).toEqual({ status: "error", message: MESSAGES.turnstile, fieldErrors: {} });
    expect(b.store.state.guestbook_entries).toHaveLength(0);
  });
});

describe("no trusted client IP (round 1, fix 2)", () => {
  it("RSVP and guestbook refuse with the generic message and save nothing", async () => {
    const { store, deps, verify } = setup();
    const noIp = { ...deps, ip: null };
    expect(await runRsvp(rsvp, noIp, 100)).toEqual({ status: "error", message: MESSAGES.generic, fieldErrors: {} });
    expect(await runGuestbookEntry(wish, noIp)).toEqual({ status: "error", message: MESSAGES.generic, fieldErrors: {} });
    expect(verify).not.toHaveBeenCalled();
    expect(store.state.rsvps).toHaveLength(0);
    expect(store.state.guestbook_entries).toHaveLength(0);
  });
});

describe("visit conversions (visitor stats AC6)", () => {
  it("a saved RSVP logs one rsvp conversion; a failing log never fails the RSVP", async () => {
    const kinds: string[] = [];
    const a = setup();
    expect((await runRsvp(rsvp, { ...a.deps, track: async (k) => void kinds.push(k) }, 100)).status).toBe("success");
    expect(kinds).toEqual(["rsvp"]);
    const b = setup();
    const failed = await runRsvp(
      rsvp,
      {
        ...b.deps,
        track: async () => {
          throw new Error("database down");
        },
      },
      100,
    );
    expect(failed.status).toBe("success");
    expect(b.store.state.rsvps).toHaveLength(1);
    expect(b.logs.join()).toContain("conversion_failed");
  });
});
