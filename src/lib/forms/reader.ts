import "server-only";
import { SupabaseFormsBackend } from "./backend/supabase";
import type { DoorsBackend } from "./backend/types";
import { selectBackendKind, type Env } from "./config";
import { formLog } from "./log";
import { getFormsRuntime } from "./runtime";

export type PublicReader = Pick<
  DoorsBackend,
  | "publicGuestbook"
  | "publicCelebration"
  | "publicSettings"
  | "publicMeetings"
  | "publicTestimonials"
  | "publicMeeting"
  | "publicAwards"
  | "publicMilestones"
  | "publicFaqs"
  | "publicExcom"
  | "publicPhotos"
  | "publicNewsletters"
  | "publicMeetingRoles"
  | "publicMeetingSlots"
  | "publicMeetingAgenda"
  | "publicMeetingRecap"
>;

/**
 * The read doors (public_guestbook, public_celebration). They need only the
 * Supabase URL and anon key, so reading still works when a form setting is
 * missing. With the fake backend it shares the forms' store. null = no way
 * to read; pages then show a gentle note instead of an error.
 */
export function publicReader(env: Env = process.env): PublicReader | null {
  try {
    const runtime = getFormsRuntime();
    if (runtime.ok) return runtime.backend;
    const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const key = env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
    if (selectBackendKind(env) === "supabase" && url && key) return new SupabaseFormsBackend(url, key);
  } catch {
    formLog("error", "reader_refused", { form: "guestbook" });
  }
  return null;
}
