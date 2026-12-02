/**
 * What the admin screens read and write. Two implementations:
 * supabase-data.ts (the signed-in admin's own session, so RLS and
 * is_admin() decide) and fake-data.ts (tests and local runs only).
 * Column names and limits follow supabase/migrations.
 */

export type GuestbookStatus = "pending" | "approved" | "rejected";
export type MeetingKind = "regular" | "milestone" | "contest";
export type MeetingStatus = "draft" | "published";
export type PersonKind = "member" | "alumni" | "guest_of_honour";

export type GuestRegistration = {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  /** YYYY-MM-DD */
  visitDate: string;
  heardFrom: string | null;
  alertStatus: "pending" | "sent" | "failed";
  handled: boolean;
  /** ISO UTC */
  createdAt: string;
};

export type Rsvp = {
  id: string;
  meetingId: string;
  meetingNumber: number | null;
  meetingTitle: string | null;
  meetingStartsAt: string | null;
  fullName: string;
  phone: string;
  email: string | null;
  attendeeType: "member" | "guest";
  partySize: number;
  createdAt: string;
};

export type ContactMessage = {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  message: string;
  alertStatus: "pending" | "sent" | "failed";
  handled: boolean;
  createdAt: string;
};

export type Wish = {
  id: string;
  displayName: string;
  message: string;
  relation: string | null;
  status: GuestbookStatus;
  createdAt: string;
  reviewedAt: string | null;
};

/** One agenda row as stored in meetings.agenda (jsonb): { time, item, who }. */
export type AgendaRow = { time: string; item: string; who: string };

export type MeetingGuest = { personId: string; roleLabel: string };

export type Meeting = {
  id: string;
  number: number;
  title: string;
  theme: string | null;
  /** ISO UTC */
  startsAt: string;
  endsAt: string | null;
  status: MeetingStatus;
  kind: MeetingKind;
  agenda: AgendaRow[];
  recap: string | null;
  venueOverride: string | null;
};

export type MeetingInput = Omit<Meeting, "id">;

export type Person = {
  id: string;
  fullName: string;
  kind: PersonKind;
  bio: string | null;
  phone: string | null;
  email: string | null;
  /** Read only in this slice (photo upload comes with the gallery). */
  photoPath: string | null;
  consentProfile: boolean;
  consentPhoto: boolean;
  consentPhone: boolean;
  consentEmail: boolean;
};

export type PersonInput = Omit<Person, "id" | "photoPath">;

export type Setting = { key: string; value: unknown; isPublic: boolean };

export type AwardCategory = "meeting_award" | "contest" | "pathways";

/** public.awards with the person's name and the meeting number, for the admin lists. */
export type AdminAward = {
  id: string;
  personId: string;
  personName: string | null;
  meetingId: string | null;
  meetingNumber: number | null;
  category: AwardCategory;
  title: string;
  /** YYYY-MM-DD */
  awardedOn: string;
  published: boolean;
};

export type AwardInput = Omit<AdminAward, "id" | "personName" | "meetingNumber">;

/** public.milestones. */
export type AdminMilestone = {
  id: string;
  /** YYYY-MM-DD */
  happenedOn: string;
  title: string;
  body: string | null;
  kind: string;
  meetingId: string | null;
  meetingNumber: number | null;
  published: boolean;
};

export type MilestoneInput = Omit<AdminMilestone, "id" | "meetingNumber">;

/** public.faqs. */
export type AdminFaq = { id: string; question: string; answer: string; sortOrder: number; published: boolean };

export type FaqInput = { question: string; answer: string; published: boolean };

/** public.testimonials with the person's name. */
export type AdminTestimonial = {
  id: string;
  personId: string;
  personName: string | null;
  quote: string;
  consent: boolean;
  published: boolean;
  sortOrder: number;
};

export type TestimonialInput = { personId: string; quote: string; consent: boolean; published: boolean };

/** public.officer_terms with the person's name. */
export type AdminOfficer = {
  id: string;
  personId: string;
  personName: string | null;
  role: string;
  /** e.g. 2026-27 */
  termLabel: string;
  sortOrder: number;
};

export type OfficerInput = { personId: string; role: string; termLabel: string; sortOrder: number };

/** One admin as public.admin_list_admins() returns it. */
export type AdminRow = { userId: string; email: string | null; addedByEmail: string | null; createdAt: string };

export type DashboardCounts = {
  pendingWishes: number;
  newGuests: number;
  newMessages: number;
};

export interface AdminData {
  /** public.is_admin() for the signed-in user. */
  isAdmin(): Promise<boolean>;
  counts(): Promise<DashboardCounts>;

  listGuestRegistrations(): Promise<GuestRegistration[]>;
  setGuestHandled(id: string, handled: boolean): Promise<void>;
  listRsvps(): Promise<Rsvp[]>;

  listContactMessages(): Promise<ContactMessage[]>;
  setMessageHandled(id: string, handled: boolean): Promise<void>;

  listWishes(status: GuestbookStatus): Promise<Wish[]>;
  setWishStatus(id: string, status: GuestbookStatus): Promise<Wish>;

  listMeetings(): Promise<Meeting[]>;
  getMeeting(id: string): Promise<Meeting | null>;
  /** Insert (id null) or update; returns the id. */
  saveMeeting(id: string | null, input: MeetingInput): Promise<string>;
  listMeetingGuests(meetingId: string): Promise<MeetingGuest[]>;
  /** Makes the chief guests of a meeting exactly this list, in this order. */
  setMeetingGuests(meetingId: string, guests: MeetingGuest[]): Promise<void>;

  listPeople(): Promise<Person[]>;
  getPerson(id: string): Promise<Person | null>;
  savePerson(id: string | null, input: PersonInput): Promise<string>;

  listSettings(): Promise<Setting[]>;
  saveSettings(rows: Setting[]): Promise<void>;

  /** Newest first. */
  listAwards(): Promise<AdminAward[]>;
  getAward(id: string): Promise<AdminAward | null>;
  saveAward(id: string | null, input: AwardInput): Promise<string>;
  deleteAward(id: string): Promise<void>;

  /** Oldest first, as the journey shows them. */
  listMilestones(): Promise<AdminMilestone[]>;
  getMilestone(id: string): Promise<AdminMilestone | null>;
  saveMilestone(id: string | null, input: MilestoneInput): Promise<string>;
  deleteMilestone(id: string): Promise<void>;

  /** In their order on the website. A new one goes last. */
  listFaqs(): Promise<AdminFaq[]>;
  getFaq(id: string): Promise<AdminFaq | null>;
  saveFaq(id: string | null, input: FaqInput): Promise<string>;
  deleteFaq(id: string): Promise<void>;
  /** sort_order = position in this list. */
  setFaqOrder(ids: string[]): Promise<void>;

  /** In their order on the website. A new one goes last. */
  listTestimonials(): Promise<AdminTestimonial[]>;
  getTestimonial(id: string): Promise<AdminTestimonial | null>;
  saveTestimonial(id: string | null, input: TestimonialInput): Promise<string>;
  deleteTestimonial(id: string): Promise<void>;
  setTestimonialOrder(ids: string[]): Promise<void>;

  /** Newest term first, then sort order. */
  listOfficers(): Promise<AdminOfficer[]>;
  getOfficer(id: string): Promise<AdminOfficer | null>;
  saveOfficer(id: string | null, input: OfficerInput): Promise<string>;
  deleteOfficer(id: string): Promise<void>;

  /** public.admin_list_admins(): admins only (not_allowed otherwise). */
  listAdmins(): Promise<AdminRow[]>;
  /**
   * public.admin_add_by_email(): adds the confirmed login with this email.
   * Already an admin: nothing happens. No confirmed login with that email:
   * not_found with detail no_confirmed_user (the same for unknown and unconfirmed).
   */
  addAdminByEmail(email: string): Promise<void>;
  removeAdmin(userId: string): Promise<void>;
}

/**
 * A refusal or failure the screens can explain in plain words.
 * not_allowed: RLS said no (not an admin). duplicate: a unique value is taken
 * (detail names it). invalid: a database check failed. last_admin: the last
 * admin cannot be removed. not_found: no such row or login (detail
 * no_confirmed_user: no confirmed login has that email). public_file:
 * PT409 move_or_delete_public_file_first. unavailable: timeout or network.
 */
export type AdminErrorCode =
  | "not_allowed"
  | "duplicate"
  | "invalid"
  | "last_admin"
  | "not_found"
  | "public_file"
  | "unavailable"
  | "unexpected";

export class AdminError extends Error {
  constructor(
    public readonly code: AdminErrorCode,
    public readonly detail: string | null = null,
  ) {
    super(`${code}${detail ? ` (${detail})` : ""}`);
    this.name = "AdminError";
  }
}

export function isAdminError(e: unknown): e is AdminError {
  return typeof e === "object" && e !== null && (e as { name?: unknown }).name === "AdminError" && typeof (e as { code?: unknown }).code === "string";
}
