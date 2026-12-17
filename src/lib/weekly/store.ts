/**
 * What the weekly job reads and writes, through the weekly_job_* doors of
 * 20261219090000_weekly_emails.sql. Two implementations: supabase-store.ts
 * (the anon key and the job's secret) and fake-store.ts (tests and local
 * runs only).
 */
import type { WeeklyLogRow, WeeklyMeeting, WeeklyMessage, WeeklyPerson, WeeklySlot } from "./planner";

export type WeeklyState = {
  /** The master switch (site_settings weekly.emails_on). */
  enabled: boolean;
  /** The next published website meeting starting within 7 days, or none. */
  meetings: WeeklyMeeting[];
  slots: WeeklySlot[];
  /** Members with an email and the emails on, with their stop-link token. */
  people: WeeklyPerson[];
  log: WeeklyLogRow[];
};

export type WeeklyRunOutcome = "ok" | "nothing_due" | "some_failed" | "off" | "not_configured" | "failed";

/** One run as weekly_email_runs keeps it: counts and codes only. */
export type WeeklyRun = {
  outcome: WeeklyRunOutcome;
  meetingNumber: number | null;
  message: WeeklyMessage | null;
  sent: number;
  failed: number;
  codes: string[];
};

export interface WeeklyJobStore {
  state(): Promise<WeeklyState>;
  /** The people claimed now (new, or failed before); never one already sent or being sent. */
  claim(meetingId: string, message: WeeklyMessage, personIds: string[]): Promise<string[]>;
  /** A claimed row becomes sent, or failed with a short code. */
  mark(meetingId: string, message: WeeklyMessage, personId: string, ok: boolean, code: string | null): Promise<void>;
  recordRun(run: WeeklyRun): Promise<void>;
}

/** A refusal or failure of the store, as a short code (bad_secret, weekly_job_not_configured, unavailable, ...). */
export class WeeklyStoreError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = "WeeklyStoreError";
  }
}

/** Short codes only: lower-case letters, digits and underscores, up to 40. */
export const isCode = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9_]{1,40}$/.test(v);

/** Send-log rows counted by message, in message order; "sending" rows count nowhere. */
export function countLog(rows: readonly { message: WeeklyMessage; status: string }[]): { message: WeeklyMessage; sent: number; failed: number }[] {
  const order: WeeklyMessage[] = ["roles_open", "still_open", "details", "final_agenda"];
  return order
    .filter((m) => rows.some((r) => r.message === m))
    .map((m) => ({
      message: m,
      sent: rows.filter((r) => r.message === m && r.status === "sent").length,
      failed: rows.filter((r) => r.message === m && r.status === "failed").length,
    }));
}
