import type { FakePersonRow, FakeStore } from "@/lib/forms/backend/fake";
import { publicFileExists } from "@/lib/media/fake-storage";
import { MEMBER_BIO_MAX, MemberError, type MemberData, type MemberProfile, type MemberProfileInput } from "./types";

/**
 * The member's own profile on the fake store, for tests and local runs only
 * (refused in production with the fake backend, see src/lib/admin/auth-config.ts).
 * It copies member_my_profile() and member_update_profile(): the row is
 * always the one whose auth_user_id is the signed-in login; only the bio and
 * the four consent flags change; the guard_public_file trigger and the
 * people_public_photo_needs_consent check apply as for an admin; and every
 * change adds an audit row (column names only) with the member as actor.
 */
const COLUMNS = ["bio", "consent_profile", "consent_photo", "consent_phone", "consent_email"] as const;

export class FakeMemberData implements MemberData {
  constructor(
    private readonly store: FakeStore,
    private readonly userId: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private own(): FakePersonRow | undefined {
    return this.store.state.people.find((p) => p.auth_user_id === this.userId);
  }

  async myProfile(): Promise<MemberProfile | null> {
    const p = this.own();
    if (!p) return null;
    return {
      id: p.id,
      fullName: p.full_name,
      bio: p.bio,
      phone: p.phone,
      email: p.email,
      consentProfile: p.consent_profile,
      consentPhoto: p.consent_photo,
      consentPhone: p.consent_phone,
      consentEmail: p.consent_email,
      hasPhoto: p.photo_path !== null,
    };
  }

  async updateMyProfile(input: MemberProfileInput): Promise<void> {
    const bio = input.bio?.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "") || null;
    if (bio !== null && [...bio].length > MEMBER_BIO_MAX) throw new MemberError("invalid");
    const p = this.own();
    if (!p) throw new MemberError("not_linked");
    const next = {
      bio,
      consent_profile: input.consentProfile,
      consent_photo: input.consentPhoto,
      consent_phone: input.consentPhone,
      consent_email: input.consentEmail,
    };
    // private.guard_public_file('photo_path', 'consent_profile', 'consent_photo'), then the table check
    const lost = (p.consent_profile && !next.consent_profile) || (p.consent_photo && !next.consent_photo);
    if (lost && publicFileExists(this.store.state, p.photo_path)) throw new MemberError("public_photo");
    if (p.photo_path?.startsWith("public-media/") && !next.consent_photo) throw new MemberError("public_photo");
    const changed = COLUMNS.filter((c) => p[c] !== next[c]);
    if (changed.length === 0) return;
    Object.assign(p, next);
    this.store.state.audit_log.push({ actor: this.userId, table_name: "people", row_id: p.id, action: "update", changed_columns: [...changed], at: this.now().toISOString() });
    this.store.persist();
  }
}
