import { randomBytes } from "node:crypto";
import type { FakeGuestLogRow, FakeGuestRow, FakeStore } from "@/lib/forms/backend/fake";
import { indiaDate } from "@/lib/forms/visit-dates";
import { isRetryable } from "@/lib/weekly/planner";
import { isCode, WeeklyStoreError } from "@/lib/weekly/store";
import { GUEST_MESSAGES, daysBetween, type GuestJobRegistration, type GuestMessage } from "./planner";
import type { GuestJobStore, GuestRun, GuestState } from "./store";

/**
 * The guest_job_* doors on the fake store, for tests and local runs only
 * (the fake backend is refused in production, src/lib/forms/config.ts). It
 * copies the SQL: the same registrations, recipient rules, claim and mark.
 */

/** The registration's stop-link token, made on first use (the database makes one for every registration). */
export function fakeGuestToken(store: FakeStore, registrationId: string): string {
  const row = store.state.guest_email_tokens.find((t) => t.registration_id === registrationId);
  if (row) return row.token;
  const token = randomBytes(32).toString("hex");
  store.state.guest_email_tokens.push({ registration_id: registrationId, token });
  return token;
}

const hasEmail = (g: FakeGuestRow) => (g.email ?? "").trim() !== "" && !g.emails_stopped_at;

/** As private.guest_recipient. */
export function fakeGuestRecipient(g: FakeGuestRow | undefined, message: GuestMessage, now: Date): boolean {
  if (!g || !hasEmail(g)) return false;
  const stage = g.stage ?? "registered";
  switch (message) {
    case "welcome":
    case "reminder":
      return g.visit_date >= indiaDate(now);
    case "thank_you":
      return !!g.email_opt_in_at && (stage === "came" || stage === "came_again");
    case "come_again":
      return !!g.email_opt_in_at && stage === "came";
  }
}

export class FakeGuestStore implements GuestJobStore {
  constructor(
    private readonly store: FakeStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private get s() {
    return this.store.state;
  }

  /** As guest_job_state's room_code: the room of the one published meeting on that India date, when its room exists. */
  private roomCodeOn(cameOn: string | null): string | null {
    if (!cameOn) return null;
    const meetings = this.s.meetings.filter((m) => m.status === "published" && indiaDate(new Date(m.starts_at)) === cameOn);
    if (meetings.length !== 1) return null;
    return this.s.meeting_rooms.find((r) => r.meeting_id === meetings[0].id)?.code ?? null;
  }

  async state(): Promise<GuestState> {
    const today = indiaDate(this.now());
    const enabled = this.s.site_settings.find((r) => r.key === "guest.emails_on")?.value === true;
    const rows = this.s.guest_registrations
      .filter(hasEmail)
      .filter((g) => daysBetween(today, [g.visit_date, g.came_on ?? g.visit_date].sort()[1]) >= -10)
      .sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id.localeCompare(b.id));
    const registrations: GuestJobRegistration[] = rows.map((g) => ({
      id: g.id,
      fullName: g.full_name,
      email: (g.email ?? "").trim(),
      visitDate: g.visit_date,
      stage: g.stage ?? "registered",
      cameOn: g.came_on ?? null,
      optedIn: !!g.email_opt_in_at,
      token: fakeGuestToken(this.store, g.id),
      roomCode: this.roomCodeOn(g.came_on ?? null),
    }));
    this.store.persist();
    const ids = new Set(rows.map((g) => g.id));
    const log = this.s.guest_email_log
      .filter((l) => ids.has(l.registration_id))
      .map((l) => ({ registrationId: l.registration_id, message: l.message, status: l.status, updatedAt: new Date(l.updated_at).toISOString() }));
    return { enabled, registrations, log };
  }

  async claim(registrationId: string, message: GuestMessage): Promise<boolean> {
    if (!GUEST_MESSAGES.includes(message)) throw new WeeklyStoreError("invalid_input");
    const g = this.s.guest_registrations.find((x) => x.id === registrationId);
    if (!fakeGuestRecipient(g, message, this.now())) return false;
    const row = this.s.guest_email_log.find((l) => l.registration_id === registrationId && l.message === message);
    if (!row) {
      const id = Math.max(0, ...this.s.guest_email_log.map((l) => l.id)) + 1;
      const fresh: FakeGuestLogRow = { id, registration_id: registrationId, message, status: "sending", error_code: null, attempts: 1, updated_at: this.now().toISOString() };
      this.s.guest_email_log.push(fresh);
    } else if (isRetryable({ status: row.status, updatedAt: row.updated_at }, this.now())) {
      Object.assign(row, { status: "sending", error_code: null, attempts: row.attempts + 1, updated_at: this.now().toISOString() });
    } else {
      return false;
    }
    this.store.persist();
    return true;
  }

  async mark(registrationId: string, message: GuestMessage, ok: boolean, code: string | null): Promise<void> {
    if (code !== null && !isCode(code)) throw new WeeklyStoreError("invalid_input");
    const row = this.s.guest_email_log.find((l) => l.registration_id === registrationId && l.message === message && l.status === "sending");
    if (!row) return;
    Object.assign(row, { status: ok ? "sent" : "failed", error_code: ok ? null : (code ?? "unknown"), updated_at: this.now().toISOString() });
    this.store.persist();
  }

  async recordRun(run: GuestRun): Promise<void> {
    if (!run.codes.every(isCode) || run.codes.length > 10 || run.sent < 0 || run.failed < 0) throw new WeeklyStoreError("invalid_input");
    const id = Math.max(0, ...this.s.guest_email_runs.map((r) => r.id)) + 1;
    this.s.guest_email_runs.push({ id, ran_at: this.now().toISOString(), outcome: run.outcome, sent: run.sent, failed: run.failed, error_codes: [...run.codes] });
    this.store.persist();
  }
}
