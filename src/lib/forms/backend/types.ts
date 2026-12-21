/**
 * The write doors as the app sees them. Two adapters implement this:
 * supabase.ts (the real doors through PostgREST) and fake.ts (in memory,
 * for tests only). Parameter names and error codes follow
 * supabase/migrations/20261202090300_write_doors.sql.
 */

export type GuestRegistrationArgs = {
  p_gate_secret: string;
  p_ip_hash: string;
  p_full_name: string | null;
  p_phone: string | null;
  p_email: string | null;
  /** YYYY-MM-DD */
  p_visit_date: string | null;
  p_heard_from: string | null;
  p_consent: boolean | null;
  /** The invite code from the link's "by" (20261220090000_guest_invites.sql); unknown or malformed is ignored. */
  p_invite_code?: string | null;
  /** Ticked "Email me about future meetings"; kept only with an email. */
  p_email_opt_in?: boolean | null;
};

export type ContactMessageArgs = {
  p_gate_secret: string;
  p_ip_hash: string;
  p_full_name: string | null;
  p_email: string | null;
  p_phone: string | null;
  p_message: string | null;
  p_consent: boolean | null;
};

export type AlertForm = "guest_registration" | "contact_message";
export type AlertStatus = "sent" | "failed";

export type MarkAlertArgs = {
  p_gate_secret: string;
  p_form: AlertForm;
  p_id: string;
  p_status: AlertStatus;
};

export interface FormsBackend {
  /** Returns the new row id. Throws DoorError. */
  submitGuestRegistration(args: GuestRegistrationArgs): Promise<string>;
  submitContactMessage(args: ContactMessageArgs): Promise<string>;
  /** True if the row exists. */
  markAlertStatus(args: MarkAlertArgs): Promise<boolean>;
}

export type RsvpArgs = {
  p_gate_secret: string;
  p_ip_hash: string;
  p_meeting_number: number | null;
  p_full_name: string | null;
  p_phone: string | null;
  p_email: string | null;
  /** "member" or "guest" */
  p_attendee_type: string | null;
  /** 1 to 10 */
  p_party_size: number | null;
  p_consent: boolean | null;
};

export type GuestbookEntryArgs = {
  p_gate_secret: string;
  p_ip_hash: string;
  p_display_name: string | null;
  p_message: string | null;
  p_relation: string | null;
};

/** One row of public_guestbook(): approved wishes only, never contact data. */
export type GuestbookRow = {
  id: string;
  display_name: string;
  message: string;
  relation: string | null;
  /** timestamptz as PostgREST sends it, e.g. 2026-12-02T05:30:00+00:00 */
  created_at: string;
};

/** A chief guest inside public_celebration(), masked by consent. */
export type CelebrationGuestJson = {
  person_id: string;
  full_name: string;
  role_label: string;
  bio: string | null;
  photo_path: string | null;
  phone: string | null;
  email: string | null;
  /** The guest's message for the meeting, plain text with line breaks; null when blank (20261207090000_leader_messages.sql). */
  message: string | null;
};

/** What public_celebration() returns (jsonb), or null when there is no published milestone meeting. */
export type CelebrationJson = {
  id: string;
  number: number;
  title: string;
  theme: string | null;
  starts_at: string;
  ends_at: string | null;
  venue_override: string | null;
  agenda: unknown;
  chief_guests: CelebrationGuestJson[];
};

/** One row of public_settings(). */
export type SettingDoorRow = { key: string; value: unknown };

/** The kinds of meeting photo (public.photos.kind, 20261203090000_photo_kinds.sql). */
export const PHOTO_KINDS = ["poster", "group", "winner", "moment"] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];

/**
 * One row of public_meetings(): published meetings, no agenda or recap. The
 * poster fields are null unless the meeting's poster photo is consented,
 * published and in public-media.
 */
export type MeetingDoorRow = {
  id: string;
  number: number;
  title: string;
  theme: string | null;
  starts_at: string;
  ends_at: string | null;
  kind: "regular" | "milestone" | "contest";
  venue_override: string | null;
  poster_path: string | null;
  poster_alt_text: string | null;
};

/** One row of public_testimonials(). */
export type TestimonialDoorRow = {
  id: string;
  person_id: string;
  full_name: string;
  photo_path: string | null;
  quote: string;
  sort_order: number;
  /** One line shown under the name, e.g. "Founding member"; null when none or blank. */
  byline: string | null;
};

/** One row of public_meeting(p_number): one published meeting with its agenda, recap and public chief guests. */
export type MeetingDetailDoorRow = MeetingDoorRow & {
  /** As stored: an array of { time, item, who } objects (who is free text the admin typed). */
  agenda: unknown;
  recap: string | null;
  /** Public chief guests with their messages, masked as in public_celebration(). */
  chief_guests: CelebrationGuestJson[];
};

export type AwardCategory = "meeting_award" | "contest" | "pathways";

/** One row of public_awards(): published awards of public people. meeting_number is null unless the meeting is published. */
export type AwardDoorRow = {
  id: string;
  person_id: string;
  full_name: string;
  category: AwardCategory;
  title: string;
  /** YYYY-MM-DD */
  awarded_on: string;
  meeting_number: number | null;
};

/** One row of public_milestones(): published milestones, oldest first. */
export type MilestoneDoorRow = {
  id: string;
  /** YYYY-MM-DD */
  happened_on: string;
  title: string;
  body: string | null;
  kind: string;
  meeting_number: number | null;
  photo_path: string | null;
  photo_alt_text: string | null;
};

/** One row of public_faqs(): published questions in their order. */
export type FaqDoorRow = { id: string; question: string; answer: string; sort_order: number };

/** One row of public_excom(): officer terms of public people, newest term first, masked by consent. */
export type ExcomDoorRow = {
  term_label: string;
  role: string;
  sort_order: number;
  starts_on: string | null;
  ends_on: string | null;
  person_id: string;
  full_name: string;
  photo_path: string | null;
  phone: string | null;
  email: string | null;
  /** The officer's note, plain text with line breaks; null when blank. */
  note: string | null;
};

/** One row of public_photos(p_meeting_number): consented, published photos in public-media. */
export type PhotoDoorRow = {
  id: string;
  meeting_number: number | null;
  storage_path: string;
  caption: string | null;
  alt_text: string | null;
  sort_order: number;
  kind: PhotoKind;
};

/** One row of public_newsletters(): published issues, newest first; a path only when it is in public-media. */
export type NewsletterDoorRow = {
  id: string;
  issue_number: number;
  title: string;
  /** YYYY-MM-DD */
  published_on: string | null;
  pdf_path: string | null;
  cover_path: string | null;
};

/**
 * One row of public_meeting_roles(p_number): the T360 roles of a published
 * meeting, only when exactly one published meeting and exactly one T360
 * meeting fall on its India date. display_name is the linked person's site
 * name, only for a booked role whose person agreed to be shown; the raw T360
 * name is never returned. agenda_url and last_synced_at (the newest good sync
 * run, timestamptz) are the same on every row.
 */
export type MeetingRoleDoorRow = {
  role_name: string;
  classification: string | null;
  status: "open" | "booked";
  display_name: string | null;
  agenda_url: string | null;
  last_synced_at: string | null;
};

/**
 * One row of public_meeting_slots(p_number) (20261216090000_site_role_booking.sql):
 * a slot of a published meeting booked on the website. display_name is the
 * person's site name only with consent, "Guest" for a guest typed by ExCom.
 */
export type SlotDoorRow = {
  slot_id: string;
  role_name: string;
  status: "open" | "booked";
  display_name: string | null;
};

/** One slot in public_meeting_agenda (20261217090000_meeting_agenda.sql): the masked slot and its details. */
export type AgendaSlotDoorRow = SlotDoorRow & {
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

/** public_meeting_agenda(p_number): a published website-booked meeting, its agenda plan (null = template) and slots. */
export type MeetingAgendaDoor = {
  number: number;
  title: string;
  theme: string | null;
  starts_at: string;
  ends_at: string | null;
  plan: unknown;
  slots: AgendaSlotDoorRow[];
};

/** What site_visits records (20261218090000_visitor_stats.sql): a page view or a saved form. */
export type SiteVisitKind = "view" | "guest_registration" | "contact" | "rsvp";
export type SourceGroup = "whatsapp" | "google" | "linkedin" | "instagram" | "facebook" | "direct" | "other";
export type DeviceKind = "phone" | "tablet" | "desktop";

/** record_site_visit's arguments. Never an IP address or a user agent: only the daily visitor code. */
export type SiteVisitArgs = {
  p_gate_secret: string;
  p_kind: SiteVisitKind;
  /** 32 hex characters (src/lib/visits/visitor-code.ts). */
  p_visitor_code: string;
  /** From /, no query string, up to 300 characters; required for a view. */
  p_path: string | null;
  /** A host name only, lower case. */
  p_referrer_host: string | null;
  /** null for a click inside the site. */
  p_source: SourceGroup | null;
  /** Up to 100 characters each, no control characters. */
  p_utm_source: string | null;
  p_utm_medium: string | null;
  p_utm_campaign: string | null;
  p_device: DeviceKind | null;
  /** Two capital letters. */
  p_country: string | null;
  /** The daily IP code (32 hex, visitor-code.ts) for the per-IP limit; required for a view, null for a conversion. Never the IP. */
  p_ip_code: string | null;
};

/** Every door the site calls: the form doors above plus the celebration and guestbook doors. */
export interface DoorsBackend extends FormsBackend {
  /** Returns the new RSVP id. Throws DoorError, including PT400 rsvp_closed. */
  submitRsvp(args: RsvpArgs): Promise<string>;
  /** Returns the new wish id. The wish is always saved as pending. */
  submitGuestbookEntry(args: GuestbookEntryArgs): Promise<string>;
  /** Approved wishes, newest first. The door clamps limit to 1..100 and offset to 0 or more. */
  publicGuestbook(limit: number, offset: number): Promise<GuestbookRow[]>;
  publicCelebration(): Promise<CelebrationJson | null>;
  publicSettings(): Promise<SettingDoorRow[]>;
  publicMeetings(): Promise<MeetingDoorRow[]>;
  publicTestimonials(): Promise<TestimonialDoorRow[]>;
  /** null for an unknown or draft meeting. */
  publicMeeting(number: number): Promise<MeetingDetailDoorRow | null>;
  publicAwards(): Promise<AwardDoorRow[]>;
  publicMilestones(): Promise<MilestoneDoorRow[]>;
  publicFaqs(): Promise<FaqDoorRow[]>;
  publicExcom(): Promise<ExcomDoorRow[]>;
  /** All public photos, or those of one published meeting. */
  publicPhotos(meetingNumber: number | null): Promise<PhotoDoorRow[]>;
  publicNewsletters(): Promise<NewsletterDoorRow[]>;
  /** The role board's rows for a published meeting; empty when the meeting or its T360 match is missing or not one to one. */
  publicMeetingRoles(number: number): Promise<MeetingRoleDoorRow[]>;
  /** The slots of a published meeting booked on the website; empty for any other meeting. */
  publicMeetingSlots(number: number): Promise<SlotDoorRow[]>;
  /** The agenda of a published meeting booked on the website; null for any other meeting. */
  publicMeetingAgenda(number: number): Promise<MeetingAgendaDoor | null>;
  /** The recap of a published meeting that has ended (public_meeting_recap, jsonb as the door gives it); null otherwise. */
  publicMeetingRecap(number: number): Promise<unknown>;
  /** Records a page view or a conversion. Throws DoorError: PT400 invalid_input, PT429 rate_limited (views only: per visitor code and per IP code). */
  recordSiteVisit(args: SiteVisitArgs): Promise<boolean>;
  /** The weekly emails' stop link (weekly_emails_stop): true when the token is known (the emails are then off), false otherwise. */
  weeklyEmailsStop(token: string | null): Promise<boolean>;
  /** The guest emails' stop link (guest_emails_stop): true when the token is known (every guest email to that address is then off). */
  guestEmailsStop(token: string | null): Promise<boolean>;
}

/** PT403 gate, PT400 input, PT429 rate limit; UNKNOWN for anything else (network, PostgREST). */
export type DoorErrorCode = "PT400" | "PT403" | "PT429" | "UNKNOWN";

export class DoorError extends Error {
  constructor(
    public readonly code: DoorErrorCode,
    /** e.g. invalid_input, gate_rejected, rate_limited */
    public readonly reason: string,
    /** For PT400: the field name, e.g. phone or phone_or_email. */
    public readonly detail: string | null = null,
  ) {
    super(`${code} ${reason}${detail ? ` (${detail})` : ""}`);
    this.name = "DoorError";
  }
}

/**
 * True for a DoorError. Checks the shape, not instanceof: the server can
 * load this module more than once (startup check and each action bundle).
 */
export function isDoorError(error: unknown): error is DoorError {
  if (typeof error !== "object" || error === null) return false;
  const e = error as { name?: unknown; code?: unknown; reason?: unknown };
  return e.name === "DoorError" && typeof e.code === "string" && typeof e.reason === "string";
}
