import type { RoleDetails } from "@/lib/roles/site-booking";
import type { ClubResource } from "@/lib/resources/resources";
import type { SavedQuestion } from "@/lib/table-topics/saved";
import type { SpecialDays } from "@/lib/special-days/dates";

/**
 * A member's own profile (people row linked by auth_user_id), as the
 * database functions member_my_profile() and member_update_profile() give
 * it (supabase/migrations/20261214090000_member_profile.sql). A member reads
 * their name, phone and email on file but changes only the bio and the four
 * consent switches.
 */
export type MemberProfile = {
  id: string;
  fullName: string;
  bio: string | null;
  phone: string | null;
  email: string | null;
  consentProfile: boolean;
  consentPhoto: boolean;
  consentPhone: boolean;
  consentEmail: boolean;
  /** A photo path is set (the path itself is never sent to the member). */
  hasPhoto: boolean;
};

export type MemberProfileInput = {
  bio: string | null;
  consentProfile: boolean;
  consentPhoto: boolean;
  consentPhone: boolean;
  consentEmail: boolean;
};

/** One of the member's own upcoming roles in a meeting booked on the website (member_my_roles()). */
export type MyRole = {
  slotId: string;
  meetingNumber: number;
  /** ISO UTC */
  startsAt: string;
  roleName: string;
  details: RoleDetails;
};

/** The bio limit of the people table (char_length(bio) <= 2000). */
export const MEMBER_BIO_MAX = 2000;

export interface MemberData {
  /** The caller's own profile, or null when the login is not linked to a person. */
  myProfile(): Promise<MemberProfile | null>;
  updateMyProfile(input: MemberProfileInput): Promise<void>;
  /** The member's own roles in website-booked meetings that have not ended, soonest first. */
  myRoles(): Promise<MyRole[]>;
  /** member_book_role: books an open slot for the member. */
  bookRole(slotId: string): Promise<void>;
  /** member_withdraw_role: gives back the member's own slot. */
  withdrawRole(slotId: string): Promise<void>;
  /** member_update_role_details: the details of the member's own slot (only those its kind of role has). */
  updateRoleDetails(slotId: string, details: RoleDetails): Promise<void>;
  /** member_weekly_emails: whether the member gets the weekly meeting emails; null when not linked. */
  myWeeklyEmails(): Promise<boolean | null>;
  /** member_set_weekly_emails: turns the member's own weekly meeting emails on or off. */
  setMyWeeklyEmails(on: boolean): Promise<void>;
  /** member_special_days: the member's own birthday and anniversary; null when not linked. */
  mySpecialDays(): Promise<SpecialDays | null>;
  /** member_set_special_days: saves both; both none deletes the row. */
  setMySpecialDays(days: SpecialDays): Promise<void>;
  /** member_invite_code: the member's own invite code for /visit?by=...; null when not linked. */
  myInviteCode(): Promise<string | null>;
  /** member_club_resources: the shown club resources, in their order; none when not linked. */
  clubResources(): Promise<ClubResource[]>;
  /** member_table_topics_questions: the club's saved questions, newest date first; none when not linked. */
  tableTopicsQuestions(): Promise<SavedQuestion[]>;
  /** member_add_table_topics_question: saves one with today's date. */
  addTableTopicsQuestion(question: string): Promise<void>;
  /** member_remove_table_topics_question: the member's own, or any for an admin; else nothing happens. */
  removeTableTopicsQuestion(id: string): Promise<void>;
}

/**
 * Role booking (20261216090000_site_role_booking.sql): slot_not_found (PT404,
 * also a meeting not booked on the website), just_taken, already_has_role,
 * meeting_started, withdraw_closed (PT409), not_your_role (PT403).
 * already_saved: PT409, the same Table Topics question is there.
 * not_linked: PT404 no_linked_person. public_photo: photo or profile consent
 * cannot go off while the photo file is in public-media (PT409, or the check
 * people_public_photo_needs_consent). invalid: a check failed (PT400, 23514).
 * signed_out: no valid session. unavailable: anything else.
 */
export type MemberErrorCode =
  | "not_linked"
  | "public_photo"
  | "invalid"
  | "signed_out"
  | "unavailable"
  | "slot_not_found"
  | "just_taken"
  | "already_has_role"
  | "meeting_started"
  | "withdraw_closed"
  | "not_your_role"
  | "already_saved";

export class MemberError extends Error {
  constructor(public readonly code: MemberErrorCode) {
    super(code);
    this.name = "MemberError";
  }
}

export function isMemberError(e: unknown): e is MemberError {
  return typeof e === "object" && e !== null && (e as { name?: unknown }).name === "MemberError" && typeof (e as { code?: unknown }).code === "string";
}
