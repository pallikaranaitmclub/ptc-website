import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeFormsBackend, FakeMailTransport, FakeStore } from "./backend/fake";
import { DoorError, type FormsBackend } from "./backend/types";
import { readFormsConfig, type FormsConfig } from "./config";
import { MESSAGES } from "./fields";
import { hashIp } from "./ip";
import type { FormLogger } from "./log";
import type { MailTransport } from "./mail";
import { runContactMessage, runGuestRegistration, WELCOME_WAIT_MS, type FormsRuntime, type PipelineDeps } from "./pipeline";
import { buildFormsRuntime, checkFormsAtStartup } from "./runtime";

const NOW = new Date("2026-12-02T05:30:00.000Z"); // Wednesday, 11:00 AM India time
const IP = "203.0.113.7";
const SALT = "test-salt-not-real";
const GATE = "test-gate-secret-not-real";
const START = "4:00 PM";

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

type Setup = {
  store: FakeStore;
  deps: PipelineDeps;
  verify: ReturnType<typeof vi.fn>;
  logs: string[];
};

function setup(options: { human?: boolean; mail?: MailTransport | null | "fake"; backend?: FormsBackend; ip?: string | null } = {}): Setup {
  const store = new FakeStore();
  const verify = vi.fn(async () => options.human ?? true);
  const logs: string[] = [];
  const log: FormLogger = (_level, event, fields) => logs.push(JSON.stringify({ event, ...fields }));
  const runtime: FormsRuntime = {
    ok: true,
    config,
    backend: options.backend ?? new FakeFormsBackend({ store, gateSecret: GATE, now: () => NOW }),
    mail: options.mail === undefined || options.mail === "fake" ? new FakeMailTransport(store) : options.mail,
    verifyTurnstile: verify,
  };
  return { store, verify, logs, deps: { runtime, ip: options.ip === undefined ? IP : options.ip, now: NOW, log } };
}

const guest = {
  full_name: "Kavya Test",
  phone: "+91 90000 00001",
  email: "kavya@example.com",
  visit_date: "2026-12-06",
  heard_from: "Google",
  consent: "yes",
  company: "",
  "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX",
};

const contact = {
  full_name: "Ravi Test",
  phone: "",
  email: "ravi@example.com",
  message: "When do you meet?",
  consent: "yes",
  company: "",
  "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX",
};

afterEach(() => vi.restoreAllMocks());

describe("guest registration pipeline", () => {
  it("F1 saves one row, hashes the IP, sends one alert and thanks the guest", async () => {
    const { store, deps, verify, logs } = setup();
    const result = await runGuestRegistration(guest, deps, START);
    expect(result).toEqual({ status: "success", firstName: "Kavya", visitDate: "2026-12-06" });
    expect(verify).toHaveBeenCalledWith("XXXX.DUMMY.TOKEN.XXXX", IP, "visit");

    const { guest_registrations: rows, form_rate_limits: limits, outbox } = store.state;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ full_name: "Kavya Test", phone: "+91 90000 00001", visit_date: "2026-12-06", alert_status: "sent" });
    expect(limits).toEqual([{ form: "guest_registration", ip_hash: hashIp(IP, SALT), created_at: NOW.toISOString() }]);
    expect(limits[0].ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(store.state)).not.toContain(IP);

    expect(outbox).toHaveLength(1);
    expect(outbox[0].to).toBe("vpm-alerts@example.com");
    expect(outbox[0].text).toContain("Kavya Test");
    expect(outbox[0].text).toContain("+91 90000 00001");

    expect(logs.join("\n")).not.toMatch(/Kavya|90000|203\.0\.113|example\.com/);
  });

  it("guest invites, scenarios 1 and 7: the link's invite code and the opt-in reach the door; a forged code is ignored; with no welcome sender set up only the VPM alerts go", async () => {
    const { store, deps } = setup();
    store.state.invite_codes.push({ person_id: "p-asha", code: "0123456789abcdef" });
    const ok = await runGuestRegistration({ ...guest, by: "0123456789abcdef", email_opt_in: "on" }, deps, START);
    expect(ok.status).toBe("success");
    expect(store.state.guest_registrations[0]).toMatchObject({ invited_by: "p-asha", email_opt_in_at: NOW.toISOString(), stage: "registered" });
    const forged = await runGuestRegistration({ ...guest, phone: "+91 90000 00002", by: "fedcba9876543210" }, deps, START);
    expect(forged.status).toBe("success");
    expect(store.state.guest_registrations[1]).toMatchObject({ invited_by: null, email_opt_in_at: null });
    // no welcome sender (guest emails not set up): only the alerts to the VPM
    expect(store.state.outbox.map((m) => m.to)).toEqual(["vpm-alerts@example.com", "vpm-alerts@example.com"]);
  });

  it("deploy order: without an invite code or the opt-in, the door call leaves both new arguments out, so the old function still matches", async () => {
    const { store, deps } = setup();
    if (!deps.runtime.ok) throw new Error("runtime");
    const submit = vi.spyOn(deps.runtime.backend, "submitGuestRegistration");
    store.state.invite_codes.push({ person_id: "p-asha", code: "0123456789abcdef" });
    expect((await runGuestRegistration(guest, deps, START)).status).toBe("success");
    const plain = submit.mock.calls[0][0];
    expect(Object.keys(plain)).not.toContain("p_invite_code");
    expect(Object.keys(plain)).not.toContain("p_email_opt_in");
    expect((await runGuestRegistration({ ...guest, phone: "+91 90000 00002", by: "0123456789abcdef", email_opt_in: "on" }, deps, START)).status).toBe("success");
    expect(submit.mock.calls[1][0]).toMatchObject({ p_invite_code: "0123456789abcdef", p_email_opt_in: true });
    expect((await runGuestRegistration({ ...guest, phone: "+91 90000 00003", by: "0123456789abcdef" }, deps, START)).status).toBe("success");
    expect(submit.mock.calls[2][0]).toMatchObject({ p_invite_code: "0123456789abcdef" });
    expect(Object.keys(submit.mock.calls[2][0])).not.toContain("p_email_opt_in");
  });

  describe("the welcome at once (guest invites, scenario 1)", () => {
    it("a guest with an email: after the save and the VPM alert, the welcome sender gets the new registration's id", async () => {
      const { store, deps } = setup();
      const order: string[] = [];
      const welcome = vi.fn(async (id: string) => {
        order.push(`welcome:${id}`, `outbox:${store.state.outbox.length}`);
      });
      const result = await runGuestRegistration(guest, { ...deps, welcome }, START);
      expect(result.status).toBe("success");
      const id = store.state.guest_registrations[0].id;
      expect(welcome).toHaveBeenCalledTimes(1);
      expect(order).toEqual([`welcome:${id}`, "outbox:1"]);
    });

    it("no email, a form error or the honeypot: no welcome", async () => {
      const { deps } = setup();
      const welcome = vi.fn(async () => {});
      expect((await runGuestRegistration({ ...guest, email: "" }, { ...deps, welcome }, START)).status).toBe("success");
      expect((await runGuestRegistration({ ...guest, full_name: "" }, { ...deps, welcome }, START)).status).toBe("error");
      expect((await runGuestRegistration({ ...guest, company: "bot" }, { ...deps, welcome }, START)).status).toBe("success");
      expect(welcome).not.toHaveBeenCalled();
    });

    it("a failing welcome never fails the registration, and is logged without personal values", async () => {
      const { store, deps, logs } = setup();
      const welcome = vi.fn(async () => {
        throw new Error("Kavya kavya@example.com");
      });
      expect(await runGuestRegistration(guest, { ...deps, welcome }, START)).toMatchObject({ status: "success", firstName: "Kavya" });
      expect(store.state.guest_registrations).toHaveLength(1);
      expect(logs.join("\n")).toContain("welcome_failed");
      expect(logs.join("\n")).not.toMatch(/Kavya|example\.com|90000/);
    });

    it("a slow welcome never holds the guest longer than WELCOME_WAIT_MS", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const { deps, logs } = setup();
        const welcome = vi.fn(() => new Promise<void>(() => {}));
        const pending = runGuestRegistration(guest, { ...deps, welcome }, START);
        await vi.advanceTimersByTimeAsync(WELCOME_WAIT_MS);
        expect(await pending).toMatchObject({ status: "success" });
        expect(logs.join("\n")).toContain("welcome_slow");
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("F3 shows field errors and saves nothing", async () => {
    for (const bad of [
      { full_name: "" },
      { phone: "12345" },
      { consent: "" },
      { full_name: "a".repeat(101) },
      { email: `${"a".repeat(250)}@example.com` },
    ]) {
      const { store, deps } = setup();
      const result = await runGuestRegistration({ ...guest, ...bad }, deps, START);
      expect(result.status).toBe("error");
      expect(result.status === "error" && Object.keys(result.fieldErrors)).toHaveLength(1);
      expect(store.state.guest_registrations).toHaveLength(0);
      expect(store.state.outbox).toHaveLength(0);
    }
  });

  it("F3 accepts Tamil text and emoji in the name", async () => {
    const { store, deps } = setup();
    const result = await runGuestRegistration({ ...guest, full_name: "கவியா 🎤 Test" }, deps, START);
    expect(result).toMatchObject({ status: "success", firstName: "கவியா" });
    expect(store.state.guest_registrations[0].full_name).toBe("கவியா 🎤 Test");
  });

  it("F3 refuses a date that is not one of the offered Sundays", async () => {
    const { store, deps } = setup();
    const result = await runGuestRegistration({ ...guest, visit_date: "2026-12-07" }, deps, START);
    expect(result).toEqual({ status: "error", message: MESSAGES.fixErrors, fieldErrors: { visit_date: MESSAGES.visitDate } });
    expect(store.state.guest_registrations).toHaveLength(0);
  });

  it("F4 honeypot: looks like success, saves and sends nothing", async () => {
    const { store, deps, verify } = setup();
    const result = await runGuestRegistration({ ...guest, company: "Acme" }, deps, START);
    expect(result.status).toBe("success");
    expect(verify).toHaveBeenCalledOnce(); // Turnstile comes first, as the constitution says
    expect(store.state.guest_registrations).toHaveLength(0);
    expect(store.state.form_rate_limits).toHaveLength(0);
    expect(store.state.outbox).toHaveLength(0);
  });

  it("F4 Turnstile failure: error, nothing saved", async () => {
    const { store, deps } = setup({ human: false });
    const result = await runGuestRegistration(guest, deps, START);
    expect(result).toEqual({ status: "error", message: MESSAGES.turnstile, fieldErrors: {} });
    expect(store.state.guest_registrations).toHaveLength(0);
  });

  it("F4 Turnstile unreachable: fails closed", async () => {
    const { store, deps } = setup();
    if (deps.runtime.ok) deps.runtime.verifyTurnstile = async () => Promise.reject(new Error("network"));
    const result = await runGuestRegistration(guest, deps, START);
    expect(result).toMatchObject({ status: "error", message: MESSAGES.turnstile });
    expect(store.state.guest_registrations).toHaveLength(0);
  });

  it("F4 sixth registration from one IP within 10 minutes is refused", async () => {
    const { store, deps } = setup();
    for (let i = 0; i < 5; i++) {
      expect((await runGuestRegistration({ ...guest, full_name: `Guest ${i}` }, deps, START)).status).toBe("success");
    }
    const sixth = await runGuestRegistration({ ...guest, full_name: "Guest 6" }, deps, START);
    expect(sixth).toEqual({ status: "error", message: MESSAGES.rateLimited, fieldErrors: {} });
    expect(store.state.guest_registrations).toHaveLength(5);
    // another IP is not affected
    const other = await runGuestRegistration(guest, { ...deps, ip: "198.51.100.9" }, START);
    expect(other.status).toBe("success");
  });

  it("F5 mail transport throws: row saved, alert marked failed, guest still thanked", async () => {
    const { store, deps } = setup({
      mail: {
        send: async () => {
          throw new Error("smtp down");
        },
      },
    });
    const result = await runGuestRegistration(guest, deps, START);
    expect(result.status).toBe("success");
    expect(store.state.guest_registrations).toHaveLength(1);
    expect(store.state.guest_registrations[0].alert_status).toBe("failed");
  });

  it("F5 no RESEND_API_KEY: no mail transport, no network call, alert marked failed", async () => {
    const env = {
      FORMS_GATE_SECRET: GATE,
      IP_HASH_SALT: SALT,
      TURNSTILE_SECRET_KEY: "0x4AAAAAAAnot-a-real-secret",
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key-not-real",
      ALERT_FROM_EMAIL: "website@example.com",
      VPM_ALERT_EMAIL: "vpm-alerts@example.com",
    };
    const real = buildFormsRuntime(env);
    expect(real.ok && real.mail).toBeNull();

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { store, deps } = setup({ mail: null });
    const result = await runGuestRegistration(guest, deps, START);
    expect(result.status).toBe("success");
    expect(store.state.guest_registrations[0].alert_status).toBe("failed");
    expect(store.state.outbox).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("F7 missing settings: generic message, nothing checked or saved", async () => {
    const { store, deps, verify } = setup();
    const result = await runGuestRegistration(guest, { ...deps, runtime: { ok: false, missing: ["FORMS_GATE_SECRET"] } }, START);
    expect(result).toEqual({ status: "error", message: MESSAGES.generic, fieldErrors: {} });
    expect(verify).not.toHaveBeenCalled();
    expect(store.state.guest_registrations).toHaveLength(0);
  });

  it("F7 missing gate secret or Supabase settings make the runtime unavailable", () => {
    expect(buildFormsRuntime({ IP_HASH_SALT: SALT, TURNSTILE_SECRET_KEY: "x" })).toEqual({
      ok: false,
      missing: ["FORMS_GATE_SECRET", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"],
    });
    expect(() => buildFormsRuntime({ PTC_BACKEND: "fake", VERCEL_ENV: "production" })).toThrow(/not allowed/);
  });

  it("F7 a wrong gate secret at the door shows only the generic message", async () => {
    const store = new FakeStore();
    const backend = new FakeFormsBackend({ store, gateSecret: "a-different-secret", now: () => NOW });
    const { deps } = setup({ backend });
    const result = await runGuestRegistration(guest, deps, START);
    expect(result).toEqual({ status: "error", message: MESSAGES.generic, fieldErrors: {} });
    expect(store.state.guest_registrations).toHaveLength(0);
  });

  it("maps a door field error and hides unknown errors", async () => {
    const foreign = Object.assign(new Error("x"), { name: "DoorError", code: "PT429", reason: "rate_limited", detail: null });
    const r0 = await runGuestRegistration(guest, setup({ backend: { submitGuestRegistration: async () => Promise.reject(foreign), submitContactMessage: async () => "", markAlertStatus: async () => false } }).deps, START);
    expect(r0).toEqual({ status: "error", message: MESSAGES.rateLimited, fieldErrors: {} });
    const throwing = (error: Error): FormsBackend => ({
      submitGuestRegistration: async () => Promise.reject(error),
      submitContactMessage: async () => Promise.reject(error),
      markAlertStatus: async () => false,
    });
    const r1 = await runGuestRegistration(guest, setup({ backend: throwing(new DoorError("PT400", "invalid_input", "phone")) }).deps, START);
    expect(r1).toEqual({ status: "error", message: MESSAGES.fixErrors, fieldErrors: { phone: MESSAGES.phoneInvalid } });
    const r2 = await runGuestRegistration(guest, setup({ backend: throwing(new Error("relation secret does not exist")) }).deps, START);
    expect(r2).toEqual({ status: "error", message: MESSAGES.generic, fieldErrors: {} });
    const r3 = await runGuestRegistration(guest, setup({ backend: throwing(new DoorError("PT400", "invalid_input", "ip_hash")) }).deps, START);
    expect(r3).toEqual({ status: "error", message: MESSAGES.generic, fieldErrors: {} });
  });
});

describe("contact pipeline (F6)", () => {
  it("needs a phone or an email and saves nothing without one", async () => {
    const { store, deps } = setup();
    const result = await runContactMessage({ ...contact, email: "" }, deps);
    expect(result).toEqual({ status: "error", message: MESSAGES.fixErrors, fieldErrors: { phone_or_email: MESSAGES.phoneOrEmail } });
    expect(store.state.contact_messages).toHaveLength(0);
  });

  it("saves a valid message, sends the alert and says thank you", async () => {
    const { store, deps } = setup();
    const result = await runContactMessage(contact, deps);
    expect(result).toEqual({ status: "success", firstName: "Ravi" });
    expect(store.state.contact_messages).toHaveLength(1);
    expect(store.state.contact_messages[0].alert_status).toBe("sent");
    expect(store.state.outbox[0].text).toContain("When do you meet?");
  });

  it("asks Turnstile for the contact action with the trusted IP (round 1, fix 4)", async () => {
    const { deps, verify } = setup();
    await runContactMessage(contact, deps);
    expect(verify).toHaveBeenCalledWith("XXXX.DUMMY.TOKEN.XXXX", IP, "contact");
  });

  it("enforces 1000 characters", async () => {
    const { store, deps } = setup();
    const result = await runContactMessage({ ...contact, message: "a".repeat(1001) }, deps);
    expect(result).toMatchObject({ status: "error", fieldErrors: { message: MESSAGES.messageTooLong } });
    expect(store.state.contact_messages).toHaveLength(0);
    expect((await runContactMessage({ ...contact, message: "a".repeat(1000) }, deps)).status).toBe("success");
  });

  it("F4 honeypot on contact saves nothing", async () => {
    const { store, deps } = setup();
    expect((await runContactMessage({ ...contact, company: "x" }, deps)).status).toBe("success");
    expect(store.state.contact_messages).toHaveLength(0);
    expect(store.state.outbox).toHaveLength(0);
  });
});

it("config fixture matches what readFormsConfig builds for the fake", () => {
  const r = readFormsConfig({
    PTC_BACKEND: "fake",
    FORMS_GATE_SECRET: GATE,
    IP_HASH_SALT: SALT,
    TURNSTILE_SECRET_KEY: config.turnstileSecret,
    ALERT_FROM_EMAIL: "website@example.com",
    VPM_ALERT_EMAIL: "vpm-alerts@example.com",
  });
  expect(r).toEqual({ ok: true, config });
});

describe("no trusted client IP (round 1, fix 2)", () => {
  it("refuses with the generic message before Turnstile, and saves nothing", async () => {
    for (const run of [
      (deps: PipelineDeps) => runGuestRegistration(guest, deps, START),
      (deps: PipelineDeps) => runContactMessage(contact, deps),
    ]) {
      const { store, deps, verify, logs } = setup({ ip: null });
      expect(await run(deps)).toEqual({ status: "error", message: MESSAGES.generic, fieldErrors: {} });
      expect(verify).not.toHaveBeenCalled();
      expect(store.state.guest_registrations).toHaveLength(0);
      expect(store.state.contact_messages).toHaveLength(0);
      expect(store.state.form_rate_limits).toHaveLength(0);
      expect(logs.join()).toContain("client_ip_missing");
    }
  });
});

describe("startup checks (round 1, fixes 1 and 2)", () => {
  const SUPABASE_ENV = {
    FORMS_GATE_SECRET: GATE,
    IP_HASH_SALT: SALT,
    TURNSTILE_SECRET_KEY: "0x4AAAAAAAnot-a-real-secret",
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key-not-real",
    RESEND_API_KEY: "re_test_not_real",
    ALERT_FROM_EMAIL: "website@example.com",
    VPM_ALERT_EMAIL: "vpm-alerts@example.com",
  };
  const run = (env: Record<string, string>) => {
    const lines: { level: string; event: string; fields?: Record<string, unknown> }[] = [];
    checkFormsAtStartup(env, (level, event, fields) => lines.push({ level, event, fields }), buildFormsRuntime(env));
    return lines;
  };

  it("a Turnstile test key with the real database is a startup error and the forms are off", async () => {
    const env = { ...SUPABASE_ENV, VERCEL: "1", TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA" };
    const lines = run(env);
    expect(lines).toContainEqual({ level: "error", event: "turnstile_test_key_refused", fields: { refused: ["TURNSTILE_SECRET_KEY"] } });
    const runtime = buildFormsRuntime(env);
    expect(runtime.ok).toBe(false);
    const { deps, verify } = setup();
    const result = await runGuestRegistration(guest, { ...deps, runtime }, START);
    expect(result).toEqual({ status: "error", message: MESSAGES.generic, fieldErrors: {} });
    expect(verify).not.toHaveBeenCalled();
  });

  it("the real database with no trusted IP header is a startup error", () => {
    expect(run(SUPABASE_ENV)).toContainEqual({ level: "error", event: "no_trusted_ip_header", fields: {} });
    expect(run({ ...SUPABASE_ENV, VERCEL: "1" }).map((l) => l.event)).toEqual(["forms_ready"]);
    expect(run({ ...SUPABASE_ENV, TRUSTED_IP_HEADER: "cf-connecting-ip" }).map((l) => l.event)).toEqual(["forms_ready"]);
  });
});

describe("visit conversions (visitor stats AC6)", () => {
  it("a saved guest registration logs one guest_registration conversion", async () => {
    const { deps } = setup();
    const kinds: string[] = [];
    const result = await runGuestRegistration(guest, { ...deps, track: async (k) => void kinds.push(k) }, START);
    expect(result.status).toBe("success");
    expect(kinds).toEqual(["guest_registration"]);
  });

  it("a saved contact message logs one contact conversion", async () => {
    const { deps } = setup();
    const kinds: string[] = [];
    expect((await runContactMessage(contact, { ...deps, track: async (k) => void kinds.push(k) })).status).toBe("success");
    expect(kinds).toEqual(["contact"]);
  });

  it("a failing conversion log never fails the form, and is logged without personal values", async () => {
    const { deps, logs, store } = setup();
    const track = async () => {
      throw new Error("database down");
    };
    expect(await runGuestRegistration(guest, { ...deps, track }, START)).toEqual({ status: "success", firstName: "Kavya", visitDate: "2026-12-06" });
    expect((await runContactMessage(contact, { ...deps, track })).status).toBe("success");
    expect(store.state.guest_registrations).toHaveLength(1);
    expect(logs.filter((l) => l.includes("conversion_failed"))).toHaveLength(2);
  });

  it("nothing is logged for a refused form, the honeypot or a form error", async () => {
    const kinds: string[] = [];
    const track = async (k: string) => void kinds.push(k);
    await runGuestRegistration({ ...guest, company: "bot" }, { ...setup().deps, track }, START);
    await runGuestRegistration({ ...guest, phone: "" }, { ...setup().deps, track }, START);
    await runGuestRegistration(guest, { ...setup({ human: false }).deps, track }, START);
    expect(kinds).toEqual([]);
  });
});
