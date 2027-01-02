/**
 * What the admin screens read and write. Two implementations:
 * supabase-data.ts (the signed-in admin's own session, so RLS and
 * is_admin() decide) and fake-data.ts (tests and local runs only).
 * Column names and limits follow supabase/migrations.
 */

import type { SpecialDays } from "@/lib/special-days/dates";
import type { AdminResource, ResourceInput } from "@/lib/resources/resources";
import type { AgendaPlan } from "@/lib/roles/agenda";
import type { RoleDetails } from "@/lib/roles/site-booking";

export type GuestbookStatus = "pending" | "approved" | "rejected";
export type MeetingKind = "regular" | "milestone" | "contest";
export type MeetingStatus = "draft" | "published";
export type PersonKind = "member" | "alumni" | "guest_of_honour";
import type { PhotoKind } from "@/lib/forms/backend/types";
import type { WeeklyMessage } from "@/lib/weekly/planner";
import type { WeeklyRun } from "@/lib/weekly/store";
import type { GuestMessage, GuestStage } from "@/lib/guests/planner";
export type { PhotoKind } from "@/lib/forms/backend/types";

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
  /** The person whose invite link the guest used (20261220090000_guest_invites.sql). */
  invitedBy: { id: string; name: string } | null;
  stage: GuestStage;
  /** YYYY-MM-DD (India) */
  cameOn: string | null;
  cameAgainOn: string | null;
  joinedOn: string | null;
  /** Ticked "Email me about future meetings". */
  emailOptIn: boolean;
  /** Used the stop link in a guest email. */
  emailsStopped: boolean;
  /** Guest emails that went (guest_email_log, status sent). */
  emailsSent: GuestMessage[];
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

/** A chief guest of a meeting. message: plain text, at most 1000 characters; public only with the person (consent_profile). */
export type MeetingGuest = { personId: string; roleLabel: string; message: string | null };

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
  /** "<bucket>/people/<file>"; changed only through savePersonChoice (media-flows.ts), which moves the file in the required order. */
  photoPath: string | null;
  consentProfile: boolean;
  consentPhoto: boolean;
  consentPhone: boolean;
  consentEmail: boolean;
  /** people.t360_name: the person's name in T360, admin-only; the next sync links their T360 bookings to them. */
  t360Name: string | null;
};

/**
 * t360Name and photoPath left out (undefined) keep the stored value, so callers
 * that do not show the field never clear it. photoPath is set only by the
 * photo flow (savePersonChoice), which keeps the file in step with the row.
 */
export type PersonInput = Omit<Person, "id" | "photoPath" | "t360Name"> & { t360Name?: string | null; photoPath?: string | null };

/** public.t360_meetings: a meeting as the sync copied it from T360. */
export type T360Meeting = {
  t360MeetingId: string;
  /** YYYY-MM-DD, the India date T360 gives. */
  meetingDate: string;
  number: number | null;
  /** HH:MM:SS India time, as T360 gives it. */
  startTime: string | null;
  endTime: string | null;
  agendaUrl: string | null;
};

/** public.meeting_roles with the linked person's site name. t360Name is the raw T360 name (admin-only). */
export type AdminMeetingRole = {
  id: string;
  t360RoleId: string;
  t360MeetingId: string;
  roleName: string;
  classification: string | null;
  status: "open" | "booked";
  t360Name: string | null;
  personId: string | null;
  personName: string | null;
};

/** meetings.role_booking: where members book a meeting's roles (20261216090000_site_role_booking.sql). */
export type RoleBooking = "t360" | "site";

/** public.meeting_role_slots with the person's site name. Open when personId and guestName are both null. */
export type AdminRoleSlot = {
  id: string;
  meetingId: string;
  roleName: string;
  personId: string | null;
  personName: string | null;
  /** A guest's name as ExCom typed it; the website shows only "Guest". */
  guestName: string | null;
  details: RoleDetails;
};

/** Who an admin puts in a slot: a person, a guest by name, or nobody (clear). */
export type SlotHolder = { personId: string } | { guestName: string } | null;

/** The newest rows of public.t360_sync_runs (counts and codes only, never names). */
export type T360SyncSummary = {
  /** ISO UTC of the newest run with outcome ok, or null. */
  lastOkAt: string | null;
  /**
   * The newest real run (ok or refused), or null when the sync has never run.
   * Never a wrong-secret call: anyone with the public key can make one.
   */
  lastRun: { ranAt: string; outcome: "ok" | "refused"; errorCode: string | null } | null;
  /** Wrong-secret calls (outcome unauthorized) logged in the last hour; the log keeps at most 30 an hour. */
  wrongSecretLastHour: number;
};

/** The weekly emails as an admin sees them: counts and codes only, never names or emails. */
export type WeeklyStatus = {
  /** The newest row of public.weekly_email_runs, or null when the job has never run. */
  lastRun: (WeeklyRun & { ranAt: string }) | null;
  /** The meeting's public.weekly_email_log by message. failed includes rows left "sending" over 15 minutes (a stopped run); sending: in progress. */
  counts: { message: WeeklyMessage; sent: number; failed: number; sending: number }[];
  /** People who turned the emails off (people.weekly_emails false). */
  emailsOff: string[];
};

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
  /** One line under the name, e.g. "Founding member"; null when none. */
  byline: string | null;
  consent: boolean;
  published: boolean;
  sortOrder: number;
};

export type TestimonialInput = { personId: string; quote: string; byline: string | null; consent: boolean; published: boolean };

/** public.officer_terms with the person's name. */
export type AdminOfficer = {
  id: string;
  personId: string;
  personName: string | null;
  role: string;
  /** e.g. 2026-27 */
  termLabel: string;
  sortOrder: number;
  /** Plain text, at most 400 characters; public only with the person (consent_profile). */
  note: string | null;
};

export type OfficerInput = { personId: string; role: string; termLabel: string; sortOrder: number; note: string | null };

/**
 * One admin as public.admin_list_admins() returns it. secondStep is the
 * admin's two-step sign-in: none, waiting (set up, another admin has not
 * confirmed it yet) or confirmed; null when the database does not have
 * two-step sign-in yet. secondStepSetUpAt is when the authenticator app was set up.
 */
export type AdminRow = {
  userId: string;
  email: string | null;
  addedByEmail: string | null;
  createdAt: string;
  secondStep: "none" | "waiting" | "confirmed" | null;
  secondStepConfirmedAt: string | null;
  secondStepSetUpAt: string | null;
};

/**
 * public.admin_second_step_state() for the signed-in login. Not listed in
 * admin_users: listed false and the rest false. recorded: an authenticator
 * app is recorded for this admin (it may since have been removed).
 * aal2: this session passed the authenticator app code.
 */
export type SecondStepState = {
  listed: boolean;
  required: boolean;
  hasVerifiedFactor: boolean;
  confirmed: boolean;
  aal2: boolean;
  recorded: boolean;
  /** The website checked the app code for this session in the last 30 days. null: the database does not say (an older one). */
  checked: boolean | null;
};

/** The two storage buckets (supabase/migrations/20261202090400_storage.sql). */
export type MediaBucket = "public-media" | "private-media";

/** What the store knows about one file. */
export type StoredFile = { size: number; contentType: string | null };

/** A place the browser can send one file to: a signed upload URL into private-media (valid for 2 hours, reusable for its one name until then). */
export type UploadTarget = { url: string; name: string };

/** public.photos with the meeting number, for the gallery screen. */
export type AdminPhoto = {
  id: string;
  meetingId: string | null;
  meetingNumber: number | null;
  /** "<bucket>/<file>" */
  storagePath: string;
  caption: string | null;
  altText: string | null;
  consentConfirmed: boolean;
  published: boolean;
  sortOrder: number;
  createdAt: string;
  /** poster, group, winner or moment (20261203090000_photo_kinds.sql). At most one published poster per meeting. */
  kind: PhotoKind;
};

export type PhotoPatch = Partial<Pick<AdminPhoto, "storagePath" | "caption" | "altText" | "consentConfirmed" | "published" | "sortOrder" | "kind">>;

/** public.newsletters. */
export type AdminNewsletter = {
  id: string;
  issueNumber: number;
  title: string;
  /** YYYY-MM-DD, the first day of the issue's month; null when not set. */
  publishedOn: string | null;
  pdfPath: string | null;
  coverPath: string | null;
  published: boolean;
};

export type NewsletterPatch = Partial<Omit<AdminNewsletter, "id">>;

/** One row of a visitor stats table: page views and unique visitors (summed per day). */
export type VisitorCount = { key: string; views: number; uniques: number };

/** admin_visitor_stats (20261218090000_visitor_stats.sql) for one range of India dates. */
export type VisitorStats = {
  views: number;
  /** The sum of each day's unique visitors. */
  uniques: number;
  conversions: { guestRegistration: number; contact: number; rsvp: number };
  /** One entry per India date in the range, oldest first, zero days included. */
  daily: { day: string; views: number; uniques: number }[];
  /** Top 10 each, most views first. */
  pages: VisitorCount[];
  /** Source groups (whatsapp, google, ..., direct, other) of landing views; clicks inside the site have none. */
  sources: VisitorCount[];
  campaigns: VisitorCount[];
  devices: VisitorCount[];
  /** Two-letter country codes. */
  countries: VisitorCount[];
};

export type DashboardCounts = {
  pendingWishes: number;
  newGuests: number;
  newMessages: number;
};

/** One row of admin_meeting_rating_summary(): meetings with ratings, newest first. */
export type RatingSummary = {
  meetingId: string;
  meetingNumber: number;
  meetingTitle: string;
  startsAt: string;
  ratings: number;
  /** Rounded to 2 places by the database. */
  averageStars: number;
  memberRatings: number;
  guestRatings: number;
};

/** public.meeting_ratings as admins read it (who wrote one is never stored here). */
export type AdminRating = {
  id: string;
  meetingId: string;
  meetingNumber: number | null;
  stars: number;
  enjoyed: string | null;
  improve: string | null;
  comeAgain: "yes" | "maybe" | "no" | null;
  name: string | null;
  isMember: boolean;
  createdAt: string;
};

/** public.feedback_slips as admins read it, with the speaker's name. */
export type AdminSlip = {
  id: string;
  meetingId: string;
  meetingNumber: number | null;
  speakerName: string | null;
  wentWell: string | null;
  tryNext: string | null;
  writerName: string | null;
  createdAt: string;
};

/** The room code of a published meeting (public.meeting_rooms). */
export type MeetingRoomCode = { meetingId: string; number: number; startsAt: string; code: string };

export interface AdminData {
  /** public.is_admin() for the signed-in user. */
  isAdmin(): Promise<boolean>;
  counts(): Promise<DashboardCounts>;

  listGuestRegistrations(): Promise<GuestRegistration[]>;
  setGuestHandled(id: string, handled: boolean): Promise<void>;
  /** Removes a guest registration for good (the audit log keeps a record that it happened). */
  deleteGuest(id: string): Promise<void>;
  /** Moves a guest to a stage with its date (YYYY-MM-DD): came sets came_on, came_again came_again_on, joined joined_on. Audited. */
  setGuestStage(id: string, stage: GuestStage, date: string): Promise<void>;
  listRsvps(): Promise<Rsvp[]>;

  // Meeting feedback and voting (20261221090000_feedback_voting.sql) -------------------------
  /** admin_meeting_rating_summary(): refused (not_allowed) for anyone who is not an admin. */
  ratingSummary(): Promise<RatingSummary[]>;
  /** Ratings and slips, newest first, all or for one meeting. */
  listFeedback(meetingId: string | null): Promise<{ ratings: AdminRating[]; slips: AdminSlip[] }>;
  /** Removes a slip or a rating for good (audited). */
  deleteFeedbackSlip(id: string): Promise<void>;
  deleteMeetingRating(id: string): Promise<void>;
  /** The room code of every published meeting (for the thank-you text's rating link). */
  meetingRoomCodes(): Promise<MeetingRoomCode[]>;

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

  /** public.member_special_days, one entry per person with a date. */
  listSpecialDays(): Promise<{ personId: string; days: SpecialDays }[]>;
  /** Both none deletes the row. */
  saveSpecialDays(personId: string, days: SpecialDays): Promise<void>;

  // Role board (read only here; the sync job writes these through t360_apply_snapshot) ------------
  /** public.t360_meetings, by date. */
  listT360Meetings(): Promise<T360Meeting[]>;
  /** public.meeting_roles of these T360 meetings, with the linked person's name. */
  listMeetingRoles(t360MeetingIds: readonly string[]): Promise<AdminMeetingRole[]>;
  /** The newest successful run, the newest real run and the wrong-secret calls of the last hour in public.t360_sync_runs. */
  t360SyncSummary(): Promise<T360SyncSummary>;

  // Role booking on the website (members book through their own functions) ----------------------
  /** The meeting's role_booking and its slots (insertion order; the screens group them). */
  roleSlots(meetingId: string): Promise<{ roleBooking: RoleBooking; slots: AdminRoleSlot[] }>;
  /** Adds these slots, leaving out names the meeting already has (case and spaces ignored). */
  addRoleSlots(meetingId: string, names: string[]): Promise<void>;
  /** A name the meeting already has: duplicate with detail role_name. */
  renameRoleSlot(id: string, name: string): Promise<void>;
  /** Only an open slot; a booked one is invalid with detail slot_booked. */
  removeRoleSlot(id: string): Promise<void>;
  /** Puts a person or a guest in the slot, or clears it. A new holder starts with no details. */
  assignRoleSlot(id: string, holder: SlotHolder): Promise<void>;
  /** Back to t360 with bookings: invalid with detail site_bookings_exist. */
  setRoleBooking(meetingId: string, mode: RoleBooking): Promise<void>;
  /** meetings.agenda_plan (20261217090000_meeting_agenda.sql); null is the template. */
  getAgendaPlan(meetingId: string): Promise<AgendaPlan | null>;
  /** Saves the meeting's agenda changes, or null to go back to the template. A refused plan is invalid with detail plan, segments or pairings. */
  saveAgendaPlan(meetingId: string, plan: AgendaPlan | null): Promise<void>;

  listSettings(): Promise<Setting[]>;
  saveSettings(rows: Setting[]): Promise<void>;

  /** The weekly emails' newest run, this meeting's send counts (none for null) and who turned them off. */
  /** now: for telling a send in progress from one a stopped run left behind. */
  weeklyStatus(meetingId: string | null, now: Date): Promise<WeeklyStatus>;
  /** A test send may go: true (and counted) when the admin sent fewer than 5 in 10 minutes (admin_weekly_test_slot). */
  weeklyTestSlot(): Promise<boolean>;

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

  /** public.club_resources (links for members), in their order. A new one goes last. */
  listResources(): Promise<AdminResource[]>;
  getResource(id: string): Promise<AdminResource | null>;
  saveResource(id: string | null, input: ResourceInput): Promise<string>;
  deleteResource(id: string): Promise<void>;
  /** sort_order = position in this list (one group's ids). */
  setResourceOrder(ids: string[]): Promise<void>;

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

  // Storage (both buckets; RLS and the storage policies decide) ---------------
  /** A signed upload URL for one new file in private-media. Uploads never go straight to public-media. */
  createUploadUrl(name: string): Promise<UploadTarget>;
  /** Size and type of a file, or null when there is no such file. */
  fileInfo(bucket: MediaBucket, name: string): Promise<StoredFile | null>;
  /** The first bytes of a file (to check what it really is), or null when there is no such file. */
  readFileStart(bucket: MediaBucket, name: string, bytes: number): Promise<Uint8Array | null>;
  /** Moves a file between the buckets, keeping its name. Into public-media only while a consented row points at it. */
  moveFile(name: string, from: MediaBucket, to: MediaBucket): Promise<void>;
  /** Deletes a file. No such file is not an error. */
  removeFile(bucket: MediaBucket, name: string): Promise<void>;
  /** A short-lived link for an admin preview of a file (any bucket), or null when there is no such file. */
  signedFileUrl(bucket: MediaBucket, name: string, seconds: number): Promise<string | null>;

  /** Newest meeting first, then sort order. */
  listPhotos(meetingId?: string): Promise<AdminPhoto[]>;
  getPhoto(id: string): Promise<AdminPhoto | null>;
  insertPhoto(input: { meetingId: string; storagePath: string; caption: string | null; altText: string | null; kind?: PhotoKind }): Promise<string>;
  updatePhoto(id: string, patch: PhotoPatch): Promise<void>;
  deletePhoto(id: string): Promise<void>;

  /** Newest issue first. */
  listNewsletters(): Promise<AdminNewsletter[]>;
  getNewsletter(id: string): Promise<AdminNewsletter | null>;
  insertNewsletter(input: Omit<AdminNewsletter, "id">): Promise<string>;
  updateNewsletter(id: string, patch: NewsletterPatch): Promise<void>;
  deleteNewsletter(id: string): Promise<void>;

  /** public.admin_list_admins(): admins only (not_allowed otherwise). */
  listAdmins(): Promise<AdminRow[]>;
  /**
   * public.admin_add_by_email(): adds the confirmed login with this email.
   * Already an admin: nothing happens. No confirmed login with that email:
   * not_found with detail no_confirmed_user (the same for unknown and unconfirmed).
   */
  addAdminByEmail(email: string): Promise<void>;
  /** With the switch on, the last admin with two-step sign-in cannot be removed (last_admin, detail confirmed). */
  removeAdmin(userId: string): Promise<void>;

  // Two-step sign-in ---------------------------------------------------------------------------
  /** public.admin_second_step_state() for the signed-in admin; null when the database does not have it yet. */
  secondStepState(): Promise<SecondStepState | null>;
  /**
   * public.admin_confirm_second_step(): records another admin's authenticator app.
   * Refused (second_step, detail second_step_not_set_up or second_step_older_than_admin)
   * when they have none, or set it up before they became an admin.
   */
  confirmSecondStep(userId: string): Promise<void>;
  /** public.admin_require_second_step(): turns the switch on. Needs two admins with two-step sign-in (second_step, detail needs_two_confirmed_admins). */
  requireSecondStep(): Promise<void>;

  // Visitor stats (read only; the site writes visits through record_site_visit) -----------------
  /** Sums for India dates from..to (YYYY-MM-DD, both included, at most 370 days). Admins only. */
  visitorStats(from: string, to: string): Promise<VisitorStats>;
}

/**
 * A refusal or failure the screens can explain in plain words.
 * not_allowed: RLS said no (not an admin). duplicate: a unique value is taken
 * (detail poster: the meeting already has a published poster)
 * (detail names it). invalid: a database check failed. last_admin: the last
 * admin cannot be removed. not_found: no such row or login (detail
 * no_confirmed_user: no confirmed login has that email). public_file:
 * PT409 move_or_delete_public_file_first (detail: photo or newsletter when
 * known). storage_refused: a storage policy said no (for example a file into
 * public-media without a consented row). unavailable: timeout or network.
 * second_step: a two-step sign-in rule said no (detail names it).
 */
export type AdminErrorCode =
  | "not_allowed"
  | "duplicate"
  | "invalid"
  | "last_admin"
  | "not_found"
  | "public_file"
  | "second_step"
  | "storage_refused"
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
