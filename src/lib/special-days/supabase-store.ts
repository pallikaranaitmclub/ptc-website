import type { SupabaseClient } from "@supabase/supabase-js";
import type { SpecialDayEntry } from "./dates";
import type { SpecialDaysClaim, SpecialDaysStore } from "./job";

/** The special_days_job_* doors (20261225090000_special_days.sql), with the anon key and CRON_SECRET. */

const isEntry = (v: unknown): v is { name: string; kind: SpecialDayEntry["kind"]; date: string; phone?: string | null } => {
  const e = v as Record<string, unknown> | null;
  return !!e && typeof e.name === "string" && (e.kind === "birthday" || e.kind === "anniversary") && typeof e.date === "string";
};
const entries = (v: unknown): SpecialDayEntry[] | null =>
  Array.isArray(v) && v.every(isEntry) ? v.map((e) => ({ name: e.name, kind: e.kind, date: e.date, phone: e.phone ?? null })) : null;

export class SupabaseSpecialDaysStore implements SpecialDaysStore {
  constructor(
    private readonly db: Pick<SupabaseClient, "rpc">,
    private readonly secret: string,
  ) {}

  async claim(): Promise<SpecialDaysClaim> {
    const { data, error } = await this.db.rpc("special_days_job_claim", { p_secret: this.secret });
    if (error) throw new Error("special_days_claim_failed");
    const c = data as Record<string, unknown> | null;
    if (c?.status === "off" || c?.status === "nothing_today" || c?.status === "already_sent") return { status: c.status };
    const today = entries(c?.today);
    const upcoming = entries(c?.upcoming);
    if (c?.status !== "send" || typeof c.date !== "string" || typeof c.to !== "string" || !today || !upcoming) throw new Error("special_days_bad_response");
    return { status: "send", date: c.date, to: c.to, today, upcoming };
  }

  async mark(date: string, ok: boolean, code: string | null): Promise<void> {
    const { error } = await this.db.rpc("special_days_job_mark", { p_secret: this.secret, p_date: date, p_ok: ok, p_code: code });
    if (error) throw new Error("special_days_mark_failed");
  }
}
