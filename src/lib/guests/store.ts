/**
 * What the guest email job reads and writes, through the guest_job_* doors
 * of 20261220090000_guest_invites.sql. Two implementations:
 * supabase-store.ts (the anon key and the job's secret) and fake-store.ts
 * (tests and local runs only).
 */
import type { WeeklyRunOutcome } from "@/lib/weekly/store";
import type { GuestJobRegistration, GuestLogRow, GuestMessage } from "./planner";

export type GuestState = {
  /** The guest switch (site_settings guest.emails_on), separate from the weekly one. */
  enabled: boolean;
  /** Registrations with an email, not stopped, visit (or Came) within the last 10 days or later, with their stop-link token. */
  registrations: GuestJobRegistration[];
  log: GuestLogRow[];
};

/** One run as guest_email_runs keeps it: counts and codes only. */
export type GuestRun = { outcome: WeeklyRunOutcome; sent: number; failed: number; codes: string[] };

export interface GuestJobStore {
  state(): Promise<GuestState>;
  /** True when this email is claimed now (new, failed before, or left "sending" for over 15 minutes); never one sent or being sent. */
  claim(registrationId: string, message: GuestMessage): Promise<boolean>;
  /** A claimed row becomes sent, or failed with a short code. */
  mark(registrationId: string, message: GuestMessage, ok: boolean, code: string | null): Promise<void>;
  recordRun(run: GuestRun): Promise<void>;
}
