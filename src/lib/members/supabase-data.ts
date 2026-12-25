import type { SupabaseClient } from "@supabase/supabase-js";
import type { RoleDetails } from "@/lib/roles/site-booking";
import type { ClubResource } from "@/lib/resources/resources";
import type { SavedQuestion } from "@/lib/table-topics/saved";
import { specialDaysFromColumns, specialDaysToColumns, type SpecialDays, type SpecialDaysColumns } from "@/lib/special-days/dates";
import { MemberError, type MemberData, type MemberProfile, type MemberProfileInput, type MyRole } from "./types";

/**
 * The member's own profile through the two database functions, with the anon
 * key and the member's own session. Members have no table rights; the
 * functions pick the row by auth_user_id = auth.uid()
 * (supabase/migrations/20261214090000_member_profile.sql).
 * Errors: PostgREST passes the Postgres SQLSTATE in `code`
 * (https://docs.postgrest.org/en/stable/references/errors.html).
 */

type PgError = { code?: string; message?: string; details?: string | null } | null;

export function toMemberError(error: PgError): MemberError {
  const code = error?.code ?? "";
  const message = error?.message ?? "";
  if (code === "PT404" && message === "slot_not_found") return new MemberError("slot_not_found");
  if (code === "PT404") return new MemberError("not_linked");
  if (code === "PT403" && message === "not_your_role") return new MemberError("not_your_role");
  if (code === "PT409") {
    for (const c of ["just_taken", "already_has_role", "meeting_started", "withdraw_closed", "already_saved"] as const) if (message === c) return new MemberError(c);
    return new MemberError("public_photo");
  }
  if (code === "23514" && /people_public_photo_needs_consent/.test(message)) return new MemberError("public_photo");
  if (code === "PT400" || code === "23514" || code === "22001") return new MemberError("invalid");
  if (code === "42501" || code === "PGRST301" || code === "PGRST302" || code === "PGRST303") return new MemberError("signed_out");
  return new MemberError("unavailable");
}

type ProfileRow = {
  id: string;
  full_name: string;
  bio: string | null;
  phone: string | null;
  email: string | null;
  consent_profile: boolean;
  consent_photo: boolean;
  consent_phone: boolean;
  consent_email: boolean;
  has_photo: boolean;
};

type MyRoleRow = {
  slot_id: string;
  meeting_number: number;
  starts_at: string;
  role_name: string;
  speech_title: string | null;
  pathways_path: string | null;
  pathways_level: number | null;
  project: string | null;
  minutes_min: number | null;
  minutes_max: number | null;
  word: string | null;
  idiom: string | null;
  quote: string | null;
  theme: string | null;
};

export class SupabaseMemberData implements MemberData {
  constructor(private readonly db: SupabaseClient) {}

  async myProfile(): Promise<MemberProfile | null> {
    const { data, error } = await this.db.rpc("member_my_profile");
    if (error) throw toMemberError(error);
    const row = (data as ProfileRow[] | null)?.[0];
    if (!row) return null;
    return {
      id: row.id,
      fullName: row.full_name,
      bio: row.bio,
      phone: row.phone,
      email: row.email,
      consentProfile: row.consent_profile,
      consentPhoto: row.consent_photo,
      consentPhone: row.consent_phone,
      consentEmail: row.consent_email,
      hasPhoto: row.has_photo,
    };
  }

  async updateMyProfile(input: MemberProfileInput): Promise<void> {
    const { error } = await this.db.rpc("member_update_profile", {
      p_bio: input.bio,
      p_consent_profile: input.consentProfile,
      p_consent_photo: input.consentPhoto,
      p_consent_phone: input.consentPhone,
      p_consent_email: input.consentEmail,
    });
    if (error) throw toMemberError(error);
  }

  async myRoles(): Promise<MyRole[]> {
    const { data, error } = await this.db.rpc("member_my_roles");
    if (error) throw toMemberError(error);
    return ((data as MyRoleRow[] | null) ?? []).map((r) => ({
      slotId: r.slot_id,
      meetingNumber: r.meeting_number,
      startsAt: new Date(r.starts_at).toISOString(),
      roleName: r.role_name,
      details: {
        speechTitle: r.speech_title,
        pathwaysPath: r.pathways_path,
        pathwaysLevel: r.pathways_level,
        project: r.project,
        minutesMin: r.minutes_min,
        minutesMax: r.minutes_max,
        word: r.word,
        idiom: r.idiom,
        quote: r.quote,
        theme: r.theme,
      },
    }));
  }

  async bookRole(slotId: string): Promise<void> {
    const { error } = await this.db.rpc("member_book_role", { p_slot_id: slotId });
    if (error) throw toMemberError(error);
  }

  async withdrawRole(slotId: string): Promise<void> {
    const { error } = await this.db.rpc("member_withdraw_role", { p_slot_id: slotId });
    if (error) throw toMemberError(error);
  }

  async myWeeklyEmails(): Promise<boolean | null> {
    const { data, error } = await this.db.rpc("member_weekly_emails");
    if (error) throw toMemberError(error);
    return typeof data === "boolean" ? data : null;
  }

  async myInviteCode(): Promise<string | null> {
    const { data, error } = await this.db.rpc("member_invite_code");
    if (error) throw toMemberError(error);
    return typeof data === "string" ? data : null;
  }

  async clubResources(): Promise<ClubResource[]> {
    const { data, error } = await this.db.rpc("member_club_resources");
    if (error) throw toMemberError(error);
    return (data as ClubResource[] | null) ?? [];
  }

  async tableTopicsQuestions(): Promise<SavedQuestion[]> {
    const { data, error } = await this.db.rpc("member_table_topics_questions");
    if (error) throw toMemberError(error);
    const rows = (data as { id: string; question: string; asked_on: string; can_remove: boolean }[] | null) ?? [];
    return rows.map((r) => ({ id: r.id, question: r.question, askedOn: r.asked_on, canRemove: r.can_remove }));
  }

  async addTableTopicsQuestion(question: string): Promise<void> {
    const { error } = await this.db.rpc("member_add_table_topics_question", { p_question: question });
    if (error) throw toMemberError(error);
  }

  async removeTableTopicsQuestion(id: string): Promise<void> {
    const { error } = await this.db.rpc("member_remove_table_topics_question", { p_id: id });
    if (error) throw toMemberError(error);
  }

  async mySpecialDays(): Promise<SpecialDays | null> {
    const { data, error } = await this.db.rpc("member_special_days");
    if (error) throw toMemberError(error);
    return data ? specialDaysFromColumns(data as SpecialDaysColumns) : null;
  }

  async setMySpecialDays(days: SpecialDays): Promise<void> {
    const c = specialDaysToColumns(days);
    const { error } = await this.db.rpc("member_set_special_days", {
      p_birthday_month: c.birthday_month,
      p_birthday_day: c.birthday_day,
      p_anniversary_month: c.anniversary_month,
      p_anniversary_day: c.anniversary_day,
    });
    if (error) throw toMemberError(error);
  }

  async setMyWeeklyEmails(on: boolean): Promise<void> {
    const { error } = await this.db.rpc("member_set_weekly_emails", { p_on: on });
    if (error) throw toMemberError(error);
  }

  async updateRoleDetails(slotId: string, d: RoleDetails): Promise<void> {
    const { error } = await this.db.rpc("member_update_role_details", {
      p_slot_id: slotId,
      p_speech_title: d.speechTitle,
      p_pathways_path: d.pathwaysPath,
      p_pathways_level: d.pathwaysLevel,
      p_project: d.project,
      p_minutes_min: d.minutesMin,
      p_minutes_max: d.minutesMax,
      p_word: d.word,
      p_idiom: d.idiom,
      p_quote: d.quote,
      p_theme: d.theme,
    });
    if (error) throw toMemberError(error);
  }
}
