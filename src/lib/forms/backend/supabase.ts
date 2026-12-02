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
  type RsvpArgs,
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

export function toDoorError(error: RpcError): DoorError {
  const code = error?.code;
  const known: DoorErrorCode = code === "PT400" || code === "PT403" || code === "PT429" ? code : "UNKNOWN";
  if (known === "UNKNOWN") return new DoorError("UNKNOWN", "unexpected");
  return new DoorError(known, error?.message ?? "", error?.details || null);
}

export class SupabaseFormsBackend implements DoorsBackend {
  private readonly client: SupabaseClient;

  constructor(url: string, anonKey: string) {
    this.client = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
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
}
