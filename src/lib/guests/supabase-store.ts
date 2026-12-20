import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { fetchWithTimeout } from "@/lib/forms/backend/supabase";
import { toStoreError, WEEKLY_DOOR_TIMEOUT_MS, type RpcError } from "@/lib/weekly/supabase-store";
import { WeeklyStoreError } from "@/lib/weekly/store";
import type { GuestMessage, GuestStage } from "./planner";
import type { GuestJobStore, GuestRun, GuestState } from "./store";

/**
 * The guest_job_* doors (20261220090000_guest_invites.sql) with the public
 * anon key and the weekly job's secret (CRON_SECRET; the database keeps only
 * its sha256 hash). No service-role key.
 */

type Rpc = Pick<SupabaseClient, "rpc">;

type DoorState = {
  enabled: boolean;
  registrations: { id: string; full_name: string; email: string; visit_date: string; stage: GuestStage; came_on: string | null; opted_in: boolean; token: string; room_code?: string | null }[];
  log: { registration_id: string; message: GuestMessage; status: "sending" | "sent" | "failed"; updated_at: string }[];
};

function isDoorState(v: unknown): v is DoorState {
  const s = v as DoorState | null;
  return !!s && typeof s.enabled === "boolean" && Array.isArray(s.registrations) && Array.isArray(s.log);
}

export class SupabaseGuestStore implements GuestJobStore {
  constructor(
    private readonly db: Rpc,
    private readonly secret: string,
  ) {}

  static connect(url: string, anonKey: string, secret: string): SupabaseGuestStore {
    const client = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: fetchWithTimeout(WEEKLY_DOOR_TIMEOUT_MS) },
    });
    return new SupabaseGuestStore(client, secret);
  }

  private async call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.db.rpc(fn, { p_secret: this.secret, ...args });
    if (error) throw toStoreError(error as RpcError);
    return data as T;
  }

  async state(): Promise<GuestState> {
    const s = await this.call<unknown>("guest_job_state", {});
    if (!isDoorState(s)) throw new WeeklyStoreError("bad_response");
    return {
      enabled: s.enabled,
      registrations: s.registrations.map((r) => ({
        id: r.id,
        fullName: r.full_name,
        email: r.email,
        visitDate: r.visit_date,
        stage: r.stage,
        cameOn: r.came_on,
        optedIn: r.opted_in === true,
        token: r.token,
        roomCode: r.room_code ?? null,
      })),
      log: s.log.map((l) => ({ registrationId: l.registration_id, message: l.message, status: l.status, updatedAt: new Date(l.updated_at).toISOString() })),
    };
  }

  async claim(registrationId: string, message: GuestMessage): Promise<boolean> {
    const ok = await this.call<unknown>("guest_job_claim", { p_registration_id: registrationId, p_message: message });
    if (typeof ok !== "boolean") throw new WeeklyStoreError("bad_response");
    return ok;
  }

  async mark(registrationId: string, message: GuestMessage, ok: boolean, code: string | null): Promise<void> {
    await this.call("guest_job_mark", { p_registration_id: registrationId, p_message: message, p_ok: ok, p_code: code });
  }

  async recordRun(run: GuestRun): Promise<void> {
    await this.call("guest_job_record_run", { p_outcome: run.outcome, p_sent: run.sent, p_failed: run.failed, p_codes: run.codes });
  }
}
