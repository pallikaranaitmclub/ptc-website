import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  DoorError,
  type CelebrationJson,
  type ContactMessageArgs,
  type DoorErrorCode,
  type DoorsBackend,
  type GuestbookEntryArgs,
  type GuestbookRow,
  type GuestRegistrationArgs,
  type MarkAlertArgs,
  type MeetingDoorRow,
  type SettingDoorRow,
  type TestimonialDoorRow,
  type RsvpArgs,
  type AwardDoorRow,
  type ExcomDoorRow,
  type FaqDoorRow,
  type MeetingDetailDoorRow,
  type MilestoneDoorRow,
  type NewsletterDoorRow,
  type PhotoDoorRow,
  type MeetingRoleDoorRow,
  type SlotDoorRow,
  type MeetingAgendaDoor,
  type SiteVisitArgs,
} from "./types";

/**
 * The real write doors, called with supabase-js rpc() and the anon
 * (publishable) key. The doors are granted to anon and guarded by the gate
 * secret, so the service-role key is never needed here.
 * https://supabase.com/docs/reference/javascript/rpc
 * PostgREST turns SQLSTATE PTxxx into HTTP status xxx and returns
 * { code, message, details, hint }:
 * https://docs.postgrest.org/en/stable/references/errors.html#raise-errors-with-http-status-codes
 */

type RpcError = { code?: string; message?: string; details?: string | null } | null;

/** Every PostgREST call gives up after this long; the visitor then sees the generic message. */
export const DOOR_TIMEOUT_MS = 8000;

/**
 * fetch with a deadline. supabase-js passes its own signal only when asked
 * to, so both are honoured when present.
 */
export function fetchWithTimeout(ms: number, base: typeof fetch = fetch): typeof fetch {
  return (input, init) => {
    const deadline = AbortSignal.timeout(ms);
    const signal = init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline;
    return base(input, { ...init, signal });
  };
}

export function toDoorError(error: RpcError): DoorError {
  // postgrest-js reports a failed fetch as "<error name>: <message>" with no code.
  if (!error?.code && /^(TimeoutError|AbortError)\b/.test(error?.message ?? "")) return new DoorError("UNKNOWN", "timeout");
  const code = error?.code;
  const known: DoorErrorCode = code === "PT400" || code === "PT403" || code === "PT429" ? code : "UNKNOWN";
  if (known === "UNKNOWN") return new DoorError("UNKNOWN", "unexpected");
  return new DoorError(known, error?.message ?? "", error?.details || null);
}

export class SupabaseFormsBackend implements DoorsBackend {
  private readonly client: SupabaseClient;

  constructor(url: string, anonKey: string, options: { fetch?: typeof fetch; timeoutMs?: number } = {}) {
    this.client = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      // A hanging database must not hold a visitor's request open.
      global: { fetch: fetchWithTimeout(options.timeoutMs ?? DOOR_TIMEOUT_MS, options.fetch ?? fetch) },
    });
  }

  private async call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw toDoorError(error);
    return data as T;
  }

  submitGuestRegistration(args: GuestRegistrationArgs): Promise<string> {
    return this.call<string>("submit_guest_registration", args);
  }

  submitContactMessage(args: ContactMessageArgs): Promise<string> {
    return this.call<string>("submit_contact_message", args);
  }

  markAlertStatus(args: MarkAlertArgs): Promise<boolean> {
    return this.call<boolean>("mark_alert_status", args);
  }

  submitRsvp(args: RsvpArgs): Promise<string> {
    return this.call<string>("submit_rsvp", args);
  }

  submitGuestbookEntry(args: GuestbookEntryArgs): Promise<string> {
    return this.call<string>("submit_guestbook_entry", args);
  }

  async publicGuestbook(limit: number, offset: number): Promise<GuestbookRow[]> {
    return (await this.call<GuestbookRow[] | null>("public_guestbook", { p_limit: limit, p_offset: offset })) ?? [];
  }

  publicCelebration(): Promise<CelebrationJson | null> {
    return this.call<CelebrationJson | null>("public_celebration", {});
  }

  async publicSettings(): Promise<SettingDoorRow[]> {
    return (await this.call<SettingDoorRow[] | null>("public_settings", {})) ?? [];
  }

  async publicMeetings(): Promise<MeetingDoorRow[]> {
    return (await this.call<MeetingDoorRow[] | null>("public_meetings", {})) ?? [];
  }

  async publicTestimonials(): Promise<TestimonialDoorRow[]> {
    return (await this.call<TestimonialDoorRow[] | null>("public_testimonials", {})) ?? [];
  }

  async publicMeeting(number: number): Promise<MeetingDetailDoorRow | null> {
    const rows = (await this.call<MeetingDetailDoorRow[] | null>("public_meeting", { p_number: number })) ?? [];
    return rows[0] ?? null;
  }

  async publicAwards(): Promise<AwardDoorRow[]> {
    return (await this.call<AwardDoorRow[] | null>("public_awards", {})) ?? [];
  }

  async publicMilestones(): Promise<MilestoneDoorRow[]> {
    return (await this.call<MilestoneDoorRow[] | null>("public_milestones", {})) ?? [];
  }

  async publicFaqs(): Promise<FaqDoorRow[]> {
    return (await this.call<FaqDoorRow[] | null>("public_faqs", {})) ?? [];
  }

  async publicExcom(): Promise<ExcomDoorRow[]> {
    return (await this.call<ExcomDoorRow[] | null>("public_excom", {})) ?? [];
  }

  async publicPhotos(meetingNumber: number | null): Promise<PhotoDoorRow[]> {
    return (await this.call<PhotoDoorRow[] | null>("public_photos", { p_meeting_number: meetingNumber })) ?? [];
  }

  async publicNewsletters(): Promise<NewsletterDoorRow[]> {
    return (await this.call<NewsletterDoorRow[] | null>("public_newsletters", {})) ?? [];
  }

  async publicMeetingRoles(number: number): Promise<MeetingRoleDoorRow[]> {
    return (await this.call<MeetingRoleDoorRow[] | null>("public_meeting_roles", { p_number: number })) ?? [];
  }

  async publicMeetingSlots(number: number): Promise<SlotDoorRow[]> {
    return (await this.call<SlotDoorRow[] | null>("public_meeting_slots", { p_number: number })) ?? [];
  }

  async publicMeetingAgenda(number: number): Promise<MeetingAgendaDoor | null> {
    return (await this.call<MeetingAgendaDoor | null>("public_meeting_agenda", { p_number: number })) ?? null;
  }

  async publicMeetingRecap(number: number): Promise<unknown> {
    return (await this.call<unknown>("public_meeting_recap", { p_number: number })) ?? null;
  }

  recordSiteVisit(args: SiteVisitArgs): Promise<boolean> {
    return this.call<boolean>("record_site_visit", args);
  }

  async weeklyEmailsStop(token: string | null): Promise<boolean> {
    return (await this.call<boolean>("weekly_emails_stop", { p_token: token })) === true;
  }

  async guestEmailsStop(token: string | null): Promise<boolean> {
    return (await this.call<boolean>("guest_emails_stop", { p_token: token })) === true;
  }
}
