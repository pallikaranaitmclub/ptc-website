import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { MailMessage, MailTransport } from "../mail";
import { indiaDate } from "../visit-dates";
import {
  DoorError,
  type ContactMessageArgs,
  type FormsBackend,
  type GuestRegistrationArgs,
  type MarkAlertArgs,
} from "./types";

/**
 * In-memory stand-in for the database write doors, for unit and browser
 * tests only. It copies the doors' order (gate, inputs, rate limit, save),
 * limits and error codes; contract.test.ts checks it against the real SQL.
 * select.ts refuses to use it in production.
 */

type AlertState = "pending" | "sent" | "failed";

export type FakeGuestRow = {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  visit_date: string;
  heard_from: string | null;
  consent_at: string;
  alert_status: AlertState;
};

export type FakeContactRow = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  message: string;
  consent_at: string;
  alert_status: AlertState;
};

export type FakeState = {
  guest_registrations: FakeGuestRow[];
  contact_messages: FakeContactRow[];
  form_rate_limits: { form: string; ip_hash: string; created_at: string }[];
  outbox: MailMessage[];
};

export class FakeStore {
  state: FakeState = { guest_registrations: [], contact_messages: [], form_rate_limits: [], outbox: [] };

  /** With a file path, every change is also written there for browser tests to read. */
  constructor(private readonly file: string | null = null) {
    this.persist();
  }

  persist(): void {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(this.state, null, 2));
  }
}

// Helpers copied from the migration's private.* functions.

function invalid(field: string): never {
  throw new DoorError("PT400", "invalid_input", field);
}

function btrim(value: string | null): string | null {
  if (value === null) return null;
  const v = value.replace(/^ +| +$/g, "");
  return v === "" ? null : v;
}

function cleanText(value: string | null, field: string, max: number, required: boolean): string | null {
  const v = btrim(value);
  if (v === null && required) invalid(field);
  if (v !== null && [...v].length > max) invalid(field);
  return v;
}

function cleanPhone(value: string | null, field: string, required: boolean): string | null {
  const v = cleanText(value, field, 20, required);
  if (v !== null && !/^\+?[0-9][0-9 ()-]{4,19}$/.test(v)) invalid(field);
  return v;
}

function cleanEmail(value: string | null, field: string, required: boolean): string | null {
  const v = cleanText(value, field, 254, required);
  if (v !== null && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) invalid(field);
  return v;
}

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  return new Date(d.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

export type FakeBackendOptions = {
  store: FakeStore;
  /** The secret the "database" accepts. null means no hash configured. */
  gateSecret: string | null;
  now?: () => Date;
  newId?: () => string;
};

export class FakeFormsBackend implements FormsBackend {
  private readonly store: FakeStore;
  private readonly gateSecret: string | null;
  private readonly now: () => Date;
  private readonly newId: () => string;

  constructor(options: FakeBackendOptions) {
    this.store = options.store;
    this.gateSecret = options.gateSecret;
    this.now = options.now ?? (() => new Date());
    this.newId = options.newId ?? (() => crypto.randomUUID());
  }

  private checkGate(secret: string | null): void {
    if (this.gateSecret === null) throw new DoorError("PT403", "gate_not_configured");
    if (!secret || secret !== this.gateSecret) throw new DoorError("PT403", "gate_rejected");
  }

  private takeRateLimit(form: string, ipHash: string, max: number): void {
    const since = this.now().getTime() - 10 * 60_000;
    const recent = this.store.state.form_rate_limits.filter(
      (r) => r.form === form && r.ip_hash === ipHash && new Date(r.created_at).getTime() > since,
    );
    if (recent.length >= max) throw new DoorError("PT429", "rate_limited");
    this.store.state.form_rate_limits.push({ form, ip_hash: ipHash, created_at: this.now().toISOString() });
  }

  async submitGuestRegistration(a: GuestRegistrationArgs): Promise<string> {
    this.checkGate(a.p_gate_secret);
    const ip = cleanText(a.p_ip_hash, "ip_hash", 128, true)!;
    const name = cleanText(a.p_full_name, "full_name", 100, true)!;
    const phone = cleanPhone(a.p_phone, "phone", true)!;
    const email = cleanEmail(a.p_email, "email", false);
    const heard = cleanText(a.p_heard_from, "heard_from", 100, false);
    if (a.p_visit_date === null) invalid("visit_date");
    const today = indiaDate(this.now());
    if (a.p_visit_date < today || a.p_visit_date > addDays(today, 366)) invalid("visit_date");
    if (a.p_consent !== true) invalid("consent");
    this.takeRateLimit("guest_registration", ip, 5);
    const id = this.newId();
    this.store.state.guest_registrations.push({
      id,
      full_name: name,
      phone,
      email,
      visit_date: a.p_visit_date,
      heard_from: heard,
      consent_at: this.now().toISOString(),
      alert_status: "pending",
    });
    this.store.persist();
    return id;
  }

  async submitContactMessage(a: ContactMessageArgs): Promise<string> {
    this.checkGate(a.p_gate_secret);
    const ip = cleanText(a.p_ip_hash, "ip_hash", 128, true)!;
    const name = cleanText(a.p_full_name, "full_name", 100, true)!;
    const email = cleanEmail(a.p_email, "email", false);
    const phone = cleanPhone(a.p_phone, "phone", false);
    const message = cleanText(a.p_message, "message", 1000, true)!;
    if (email === null && phone === null) invalid("phone_or_email");
    if (a.p_consent !== true) invalid("consent");
    this.takeRateLimit("contact", ip, 5);
    const id = this.newId();
    this.store.state.contact_messages.push({
      id,
      full_name: name,
      email,
      phone,
      message,
      consent_at: this.now().toISOString(),
      alert_status: "pending",
    });
    this.store.persist();
    return id;
  }

  async markAlertStatus(a: MarkAlertArgs): Promise<boolean> {
    this.checkGate(a.p_gate_secret);
    if (a.p_status !== "sent" && a.p_status !== "failed") invalid("status");
    let rows: { id: string; alert_status: AlertState }[];
    if (a.p_form === "guest_registration") rows = this.store.state.guest_registrations;
    else if (a.p_form === "contact_message") rows = this.store.state.contact_messages;
    else invalid("form");
    const row = rows.find((r) => r.id === a.p_id);
    if (!row) return false;
    row.alert_status = a.p_status;
    this.store.persist();
    return true;
  }
}

/** Records alert emails in the fake store. `fail` makes every send throw. */
export class FakeMailTransport implements MailTransport {
  constructor(
    private readonly store: FakeStore,
    private readonly fail = false,
  ) {}

  async send(message: MailMessage): Promise<void> {
    if (this.fail) throw new Error("fake transport failure");
    this.store.state.outbox.push(message);
    this.store.persist();
  }
}
