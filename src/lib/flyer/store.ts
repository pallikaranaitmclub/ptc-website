import type { SupabaseClient } from "@supabase/supabase-js";
import type { FakeStore } from "@/lib/forms/backend/fake";
import { FLYER_EMAIL_KEY } from "./flyer";
import type { FlyerClaim, FlyerStore } from "./job";

/** The flyer_job_* doors (20270101090000_flyer_email.sql), with the anon key and CRON_SECRET. */
export class SupabaseFlyerStore implements FlyerStore {
  constructor(
    private readonly db: Pick<SupabaseClient, "rpc">,
    private readonly secret: string,
  ) {}

  async claim(): Promise<FlyerClaim> {
    const { data, error } = await this.db.rpc("flyer_job_claim", { p_secret: this.secret });
    if (error) throw new Error("flyer_claim_failed");
    const c = data as Record<string, unknown> | null;
    if (c?.status === "off" || c?.status === "no_meeting" || c?.status === "already_sent") return { status: c.status };
    if (c?.status !== "send" || typeof c.to !== "string" || typeof c.meeting_id !== "string" || typeof c.number !== "number") throw new Error("flyer_bad_response");
    return { status: "send", to: c.to, meetingId: c.meeting_id, number: c.number };
  }

  async mark(meetingNumber: number, ok: boolean, code: string | null): Promise<void> {
    const { error } = await this.db.rpc("flyer_job_mark", { p_secret: this.secret, p_meeting_number: meetingNumber, p_ok: ok, p_code: code });
    if (error) throw new Error("flyer_mark_failed");
  }
}

/** The same doors on the fake store, for tests and local runs only. */
export class FakeFlyerStore implements FlyerStore {
  constructor(
    private readonly store: FakeStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async claim(): Promise<FlyerClaim> {
    const s = this.store.state;
    const now = this.now().getTime();
    const value = s.site_settings.find((r) => r.key === FLYER_EMAIL_KEY)?.value;
    const to = typeof value === "string" ? value.trim() : "";
    if (!to) return { status: "off" };
    const meeting = s.meetings
      .filter((m) => m.status === "published" && Date.parse(m.starts_at) > now && Date.parse(m.starts_at) < now + 7 * 86_400_000)
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0];
    if (!meeting) return { status: "no_meeting" };
    const row = s.flyer_emails.find((r) => r.meeting_number === meeting.number);
    const stale = row?.status === "sending" && Date.parse(row.updated_at) < now - 15 * 60_000;
    if (row && row.status !== "failed" && !stale) return { status: "already_sent" };
    const fresh = { status: "sending" as const, error_code: null, updated_at: new Date(now).toISOString() };
    if (row) Object.assign(row, fresh);
    else s.flyer_emails.push({ meeting_number: meeting.number, ...fresh });
    this.store.persist();
    return { status: "send", to, meetingId: meeting.id, number: meeting.number };
  }

  async mark(meetingNumber: number, ok: boolean, code: string | null): Promise<void> {
    const row = this.store.state.flyer_emails.find((r) => r.meeting_number === meetingNumber && r.status === "sending");
    if (!row) return;
    Object.assign(row, { status: ok ? "sent" : "failed", error_code: ok ? null : (code ?? "unknown"), updated_at: this.now().toISOString() });
    this.store.persist();
  }
}
