import type { SupabaseClient } from "@supabase/supabase-js";
import { MemberError, type MemberData, type MemberProfile, type MemberProfileInput } from "./types";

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
  if (code === "PT404") return new MemberError("not_linked");
  if (code === "PT409") return new MemberError("public_photo");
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
}
