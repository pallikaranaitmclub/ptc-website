import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { fetchWithTimeout } from "@/lib/forms/backend/supabase";
import { parseAgendaPlan } from "@/lib/roles/agenda";
import type { WeeklyMessage } from "./planner";
import { isCode, WeeklyStoreError, type WeeklyJobStore, type WeeklyRun, type WeeklyState } from "./store";

/**
 * The weekly_job_* doors (20261219090000_weekly_emails.sql) with the public
 * anon key and the job's own secret (CRON_SECRET; the database keeps only its
 * sha256 hash). No service-role key: the doors return only what the job needs.
 */

type Rpc = Pick<SupabaseClient, "rpc">;
export type RpcError = { code?: string; message?: string } | null;

export const WEEKLY_DOOR_TIMEOUT_MS = 10_000;

export function toStoreError(error: RpcError): WeeklyStoreError {
  const message = error?.message ?? "";
  return new WeeklyStoreError(error?.code && /^PT\d{3}$/.test(error.code) && isCode(message) ? message : "unavailable");
}

type DoorState = {
  enabled: boolean;
  meetings: { id: string; number: number; title: string; theme: string | null; starts_at: string; ends_at: string | null; venue_override: string | null; agenda_plan: unknown }[];
  slots: ({ id: string; meeting_id: string; role_name: string; person_id: string | null; holder_name: string | null; guest: boolean } & Record<string, string | number | null | boolean>)[];
  people: { id: string; full_name: string; email: string; token: string }[];
  log: { meeting_id: string; message: WeeklyMessage; person_id: string; status: "sending" | "sent" | "failed"; updated_at: string }[];
};

function isDoorState(v: unknown): v is DoorState {
  const s = v as DoorState | null;
  return !!s && typeof s.enabled === "boolean" && [s.meetings, s.slots, s.people, s.log].every(Array.isArray);
}

const text = (v: unknown) => (typeof v === "string" ? v : null);
const num = (v: unknown) => (typeof v === "number" ? v : null);

export class SupabaseWeeklyStore implements WeeklyJobStore {
  constructor(
    private readonly db: Rpc,
    private readonly secret: string,
  ) {}

  static connect(url: string, anonKey: string, secret: string): SupabaseWeeklyStore {
    const client = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: fetchWithTimeout(WEEKLY_DOOR_TIMEOUT_MS) },
    });
    return new SupabaseWeeklyStore(client, secret);
  }

  private async call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.db.rpc(fn, { p_secret: this.secret, ...args });
    if (error) throw toStoreError(error as RpcError);
    return data as T;
  }

  async state(): Promise<WeeklyState> {
    const s = await this.call<unknown>("weekly_job_state", {});
    if (!isDoorState(s)) throw new WeeklyStoreError("bad_response");
    return {
      enabled: s.enabled,
      meetings: s.meetings.map((m) => {
        const plan = parseAgendaPlan(m.agenda_plan ?? null);
        return {
          id: m.id,
          number: m.number,
          title: m.title,
          theme: m.theme,
          startsAt: new Date(m.starts_at).toISOString(),
          endsAt: m.ends_at ? new Date(m.ends_at).toISOString() : null,
          status: "published" as const,
          roleBooking: "site" as const,
          venueOverride: m.venue_override,
          agendaPlan: plan.ok ? plan.plan : null,
        };
      }),
      slots: s.slots.map((r) => ({
        id: r.id,
        meetingId: r.meeting_id,
        roleName: r.role_name,
        personId: r.person_id,
        holderName: r.holder_name,
        guest: r.guest === true,
        details: {
          speechTitle: text(r.speech_title),
          pathwaysPath: text(r.pathways_path),
          pathwaysLevel: num(r.pathways_level),
          project: text(r.project),
          minutesMin: num(r.minutes_min),
          minutesMax: num(r.minutes_max),
          word: text(r.word),
          idiom: text(r.idiom),
          quote: text(r.quote),
          theme: text(r.theme),
        },
      })),
      // The door returns only members with an email and the emails on.
      people: s.people.map((p) => ({ id: p.id, fullName: p.full_name, email: p.email, kind: "member" as const, weeklyEmails: true, token: p.token })),
      log: s.log.map((l) => ({ meetingId: l.meeting_id, message: l.message, personId: l.person_id, status: l.status, updatedAt: new Date(l.updated_at).toISOString() })),
    };
  }

  async claim(meetingId: string, message: WeeklyMessage, personIds: string[]): Promise<string[]> {
    const ids = await this.call<unknown>("weekly_job_claim", { p_meeting_id: meetingId, p_message: message, p_person_ids: personIds });
    if (!Array.isArray(ids) || !ids.every((x) => typeof x === "string")) throw new WeeklyStoreError("bad_response");
    return ids;
  }

  async mark(meetingId: string, message: WeeklyMessage, personId: string, ok: boolean, code: string | null): Promise<void> {
    await this.call("weekly_job_mark", { p_meeting_id: meetingId, p_message: message, p_person_id: personId, p_ok: ok, p_code: code });
  }

  async recordRun(run: WeeklyRun): Promise<void> {
    await this.call("weekly_job_record_run", {
      p_outcome: run.outcome,
      p_meeting_number: run.meetingNumber,
      p_message: run.message,
      p_sent: run.sent,
      p_failed: run.failed,
      p_codes: run.codes,
    });
  }
}
