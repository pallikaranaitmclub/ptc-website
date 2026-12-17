import { randomBytes } from "node:crypto";
import type { FakeStore, FakeWeeklyLogRow } from "@/lib/forms/backend/fake";
import { parseAgendaPlan } from "@/lib/roles/agenda";
import type { RoleDetails } from "@/lib/roles/site-booking";
import { isRecipient, isRetryable, weeklyMeetings, WEEKLY_MESSAGES, type WeeklyMeeting, type WeeklyMessage, type WeeklyPerson } from "./planner";
import { isCode, WeeklyStoreError, type WeeklyJobStore, type WeeklyRun, type WeeklyState } from "./store";

/**
 * The weekly_job_* doors on the fake store, for tests and local runs only
 * (the fake backend is refused in production, src/lib/forms/config.ts). It
 * copies the SQL: the same meeting choice, recipients, claim and mark rules.
 */
const DETAIL_KEYS = {
  speechTitle: "speech_title",
  pathwaysPath: "pathways_path",
  pathwaysLevel: "pathways_level",
  project: "project",
  minutesMin: "minutes_min",
  minutesMax: "minutes_max",
  word: "word",
  idiom: "idiom",
  quote: "quote",
  theme: "theme",
} as const;

/** The person's stop-link token, made on first use (the database makes one for every person). */
export function fakeEmailToken(store: FakeStore, personId: string): string {
  const row = store.state.email_tokens.find((t) => t.person_id === personId);
  if (row) return row.token;
  const token = randomBytes(32).toString("hex");
  store.state.email_tokens.push({ person_id: personId, token });
  return token;
}

export class FakeWeeklyStore implements WeeklyJobStore {
  constructor(
    private readonly store: FakeStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private get s() {
    return this.store.state;
  }

  private meetings(): WeeklyMeeting[] {
    return this.s.meetings.map((m) => {
      const plan = parseAgendaPlan(m.agenda_plan ?? null);
      return {
        id: m.id,
        number: m.number,
        title: m.title,
        theme: m.theme,
        startsAt: new Date(m.starts_at).toISOString(),
        endsAt: m.ends_at ? new Date(m.ends_at).toISOString() : null,
        status: m.status,
        roleBooking: m.role_booking ?? "t360",
        venueOverride: m.venue_override,
        agendaPlan: plan.ok ? plan.plan : null,
      };
    });
  }

  private people(): WeeklyPerson[] {
    return this.s.people.map((p) => ({
      id: p.id,
      fullName: p.full_name,
      email: p.email === null ? null : p.email.trim(),
      kind: p.kind ?? "member",
      weeklyEmails: p.weekly_emails ?? true,
      token: null,
    }));
  }

  async state(): Promise<WeeklyState> {
    const meetings = weeklyMeetings(this.now(), this.meetings());
    const ids = new Set(meetings.map((m) => m.id));
    const enabled = this.s.site_settings.find((r) => r.key === "weekly.emails_on")?.value === true;
    if (meetings.length === 0) return { enabled, meetings: [], slots: [], people: [], log: [] };
    const slots = this.s.meeting_role_slots
      .filter((r) => ids.has(r.meeting_id))
      .map((r) => ({
        id: r.id,
        meetingId: r.meeting_id,
        roleName: r.role_name,
        personId: r.person_id,
        holderName: r.guest_name !== null ? "Guest" : (this.s.people.find((p) => p.id === r.person_id)?.full_name ?? null),
        guest: r.guest_name !== null,
        details: Object.fromEntries(Object.entries(DETAIL_KEYS).map(([k, col]) => [k, r[col] ?? null])) as RoleDetails,
      }));
    const people = this.people()
      .filter(isRecipient)
      .map((p) => ({ ...p, token: fakeEmailToken(this.store, p.id) }));
    this.store.persist();
    const log = this.s.weekly_email_log
      .filter((l) => ids.has(l.meeting_id))
      .map((l) => ({ meetingId: l.meeting_id, message: l.message, personId: l.person_id, status: l.status, updatedAt: new Date(l.updated_at).toISOString() }));
    return { enabled, meetings, slots, people, log };
  }

  async claim(meetingId: string, message: WeeklyMessage, personIds: string[]): Promise<string[]> {
    if (!WEEKLY_MESSAGES.includes(message)) throw new WeeklyStoreError("invalid_input");
    const m = this.meetings().find((x) => x.id === meetingId);
    if (!m || m.status !== "published" || m.roleBooking !== "site" || Date.parse(m.startsAt) <= this.now().getTime()) {
      throw new WeeklyStoreError("meeting_not_found");
    }
    const eligible = new Set(this.people().filter(isRecipient).map((p) => p.id));
    const claimed: string[] = [];
    for (const personId of [...new Set(personIds)]) {
      if (!eligible.has(personId)) continue;
      const row = this.s.weekly_email_log.find((l) => l.meeting_id === meetingId && l.message === message && l.person_id === personId);
      if (!row) {
        const id = Math.max(0, ...this.s.weekly_email_log.map((l) => l.id)) + 1;
        const fresh: FakeWeeklyLogRow = { id, meeting_id: meetingId, message, person_id: personId, status: "sending", error_code: null, attempts: 1, updated_at: this.now().toISOString() };
        this.s.weekly_email_log.push(fresh);
        claimed.push(personId);
      } else if (isRetryable({ status: row.status, updatedAt: row.updated_at }, this.now())) {
        Object.assign(row, { status: "sending", error_code: null, attempts: row.attempts + 1, updated_at: this.now().toISOString() });
        claimed.push(personId);
      }
    }
    this.store.persist();
    return claimed;
  }

  async mark(meetingId: string, message: WeeklyMessage, personId: string, ok: boolean, code: string | null): Promise<void> {
    if (code !== null && !isCode(code)) throw new WeeklyStoreError("invalid_input");
    const row = this.s.weekly_email_log.find((l) => l.meeting_id === meetingId && l.message === message && l.person_id === personId && l.status === "sending");
    if (!row) return;
    Object.assign(row, { status: ok ? "sent" : "failed", error_code: ok ? null : (code ?? "unknown"), updated_at: this.now().toISOString() });
    this.store.persist();
  }

  async recordRun(run: WeeklyRun): Promise<void> {
    if (!run.codes.every(isCode) || run.codes.length > 10 || run.sent < 0 || run.failed < 0) throw new WeeklyStoreError("invalid_input");
    const id = Math.max(0, ...this.s.weekly_email_runs.map((r) => r.id)) + 1;
    this.s.weekly_email_runs.push({
      id,
      ran_at: this.now().toISOString(),
      outcome: run.outcome,
      meeting_number: run.meetingNumber,
      message: run.message,
      sent: run.sent,
      failed: run.failed,
      error_codes: [...run.codes],
    });
    this.store.persist();
  }
}
