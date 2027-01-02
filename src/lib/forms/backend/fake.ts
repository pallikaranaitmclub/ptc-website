import type { AdminResource } from "@/lib/resources/resources";
import { randomBytes } from "node:crypto";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { MailMessage, MailTransport } from "../mail";
import { indiaDate } from "../visit-dates";
import { emptyFeedbackTables, type FeedbackFakeTables } from "../../feedback/fake-tables";
import { emptyMeetingDayTables, type MeetingDayFakeTables } from "../../meeting-day/fake-tables";
import { fakePublicMeetingRecap, meetingEnded } from "../../recap/fake";
import { awardVoteCategory, WALL_TITLES } from "../../recap/awards";
import {
  DoorError,
  type AwardCategory,
  type AwardDoorRow,
  type ExcomDoorRow,
  type FaqDoorRow,
  type MeetingDetailDoorRow,
  type MilestoneDoorRow,
  type NewsletterDoorRow,
  type PhotoDoorRow,
  type CelebrationGuestJson,
  type CelebrationJson,
  type MeetingDoorRow,
  type PhotoKind,
  type SettingDoorRow,
  type TestimonialDoorRow,
  type ContactMessageArgs,
  type DoorsBackend,
  type GuestbookEntryArgs,
  type GuestbookRow,
  type GuestRegistrationArgs,
  type MarkAlertArgs,
  type MeetingRoleDoorRow,
  type SlotDoorRow,
  type MeetingAgendaDoor,
  type RsvpArgs,
  type SiteVisitArgs,
  type SiteVisitKind,
  type SourceGroup,
  type DeviceKind,
} from "./types";

/**
 * In-memory stand-in for the database write doors, for unit and browser
 * tests only. It copies the doors' order (gate, inputs, rate limit, save),
 * limits and error codes; contract.test.ts checks it against the real SQL.
 * select.ts refuses to use it in production.
 */

type AlertState = "pending" | "sent" | "failed";

export type FakeGuestRow = {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  visit_date: string;
  heard_from: string | null;
  consent_at: string;
  alert_status: AlertState;
  /** Set by an admin once someone has followed up. */
  handled?: boolean;
  created_at?: string;
  // Guest invites (20261220090000_guest_invites.sql); missing means null or 'registered'.
  invited_by?: string | null;
  email_opt_in_at?: string | null;
  stage?: "registered" | "came" | "came_again" | "joined";
  came_on?: string | null;
  came_again_on?: string | null;
  joined_on?: string | null;
  emails_stopped_at?: string | null;
};

export type FakeContactRow = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  message: string;
  consent_at: string;
  alert_status: AlertState;
  handled?: boolean;
  created_at?: string;
};

export type FakeRsvpRow = {
  id: string;
  meeting_id: string;
  full_name: string;
  phone: string;
  email: string | null;
  attendee_type: "member" | "guest";
  party_size: number;
  consent_at: string;
  created_at: string;
};

export type FakeGuestbookRow = {
  id: string;
  display_name: string;
  message: string;
  relation: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
};

/** The parts of public.meetings the doors read. */
export type FakeMeetingRow = {
  id: string;
  number: number;
  title: string;
  theme: string | null;
  starts_at: string;
  ends_at: string | null;
  status: "draft" | "published";
  kind: "regular" | "milestone" | "contest";
  venue_override: string | null;
  agenda: unknown;
  recap?: string | null;
  /** Where members book roles (20261216090000_site_role_booking.sql); missing means t360. */
  role_booking?: "t360" | "site";
  /** Agenda changes (20261217090000_meeting_agenda.sql); missing or null means the template. */
  agenda_plan?: unknown;
};

export type FakePersonRow = {
  id: string;
  full_name: string;
  bio: string | null;
  photo_path: string | null;
  phone: string | null;
  email: string | null;
  consent_profile: boolean;
  consent_photo: boolean;
  consent_phone: boolean;
  consent_email: boolean;
  kind?: "member" | "alumni" | "guest_of_honour";
  /** The member's login (people.auth_user_id); missing means none. */
  auth_user_id?: string | null;
  /** Weekly meeting emails (20261219090000_weekly_emails.sql); missing means on. */
  weekly_emails?: boolean;
};

export type FakeMeetingGuestRow = {
  id?: string;
  meeting_id: string;
  person_id: string;
  role_label: string;
  sort_order: number;
  /** Plain text, at most 1000 characters; missing means none. */
  message?: string | null;
};

/** public.site_settings: value is any JSON; the app stores strings. */
export type FakeSettingRow = { key: string; value: unknown; is_public: boolean };

/** public.admin_users. The second_step_* columns are the authenticator app recorded for this admin (absent = null). */
export type FakeAdminRow = {
  user_id: string;
  added_by: string | null;
  created_at: string;
  second_step_factor_id?: string | null;
  second_step_confirmed_at?: string | null;
  second_step_confirmed_by?: string | null;
};

/** auth.mfa_factors as the fake sign-in keeps it: the authenticator apps of the fake logins (test keys, not secrets). */
export type FakeFactorRow = { id: string; user_id: string; status: "unverified" | "verified"; factor_type: "totp"; created_at: string; secret: string };

/** private.admin_security: the switch "Require two-step sign-in for all admins". */
export type FakeAdminSecurity = { second_step_required: boolean; required_at: string | null; required_by: string | null };
/** auth.mfa_challenges as the fake sign-in keeps it: one code check for an app; verified_at is when the code was accepted. */
export type FakeChallengeRow = { id: string; factor_id: string; created_at: string; verified_at: string | null };
/** private.second_step_passed_challenges: code checks the website passed (kept 24 hours). */
export type FakePassedChallengeRow = { challenge_id: string; user_id: string; passed_at: string };
/** private.second_step_sessions: sessions the website checked the authenticator code for, and with which app (counted for 30 days). */
export type FakeCheckedSessionRow = { session_id: string; user_id: string; factor_id: string; checked_at: string };
/** private.second_step_site_tries: code checks on the website in the last 15 minutes, per login. */
export type FakeCodeTryRow = { user_id: string; tried_at: string };

export type FakeTestimonialRow = {
  id: string;
  person_id: string;
  quote: string;
  consent: boolean;
  published: boolean;
  sort_order: number;
  byline?: string | null;
};

export type FakeAwardRow = {
  id: string;
  person_id: string;
  meeting_id: string | null;
  category: AwardCategory;
  title: string;
  /** YYYY-MM-DD */
  awarded_on: string;
  published: boolean;
};

export type FakeMilestoneRow = {
  id: string;
  /** YYYY-MM-DD */
  happened_on: string;
  title: string;
  body: string | null;
  kind: string;
  meeting_id: string | null;
  photo_id: string | null;
  published: boolean;
};

export type FakeFaqRow = { id: string; question: string; answer: string; sort_order: number; published: boolean };

export type FakeOfficerRow = {
  id: string;
  person_id: string;
  role: string;
  /** e.g. 2026-27 */
  term_label: string;
  starts_on: string | null;
  ends_on: string | null;
  sort_order: number;
  /** Plain text, at most 400 characters; missing means none. */
  note?: string | null;
};

export type FakePhotoRow = {
  id: string;
  meeting_id: string | null;
  storage_path: string;
  caption: string | null;
  alt_text: string | null;
  consent_confirmed: boolean;
  published: boolean;
  sort_order: number;
  created_at?: string;
  /** Missing means moment, the column default. */
  kind?: PhotoKind;
};

/** public.newsletters. */
export type FakeNewsletterRow = {
  id: string;
  issue_number: number;
  title: string;
  /** YYYY-MM-DD */
  published_on: string | null;
  pdf_path: string | null;
  cover_path: string | null;
  published: boolean;
};

/** storage.objects in the two buckets, with the file itself (base64) so the fake can serve it. */
export type FakeStorageObject = {
  bucket_id: "public-media" | "private-media";
  name: string;
  content_type: string | null;
  size: number;
  /** base64 */
  data: string;
  cache_control: string | null;
  created_at: string;
};

/** A signed upload or read link the fake storage has handed out. */
export type FakeStorageToken = {
  token: string;
  kind: "upload" | "read";
  bucket_id: "public-media" | "private-media";
  name: string;
  /** ISO UTC */
  expires_at: string;
  /** Who asked for it (the signed-in admin). */
  actor: string;
};

/** public.audit_log: column names only, never values. */
export type FakeAuditRow = {
  actor: string | null;
  table_name: string;
  row_id: string | null;
  action: "insert" | "update" | "delete";
  changed_columns: string[];
  at: string;
};

/** public.t360_meetings: one T360 meeting, by its India date (20261211090000_role_board.sql). */
export type FakeT360MeetingRow = {
  t360_meeting_id: string;
  /** YYYY-MM-DD, the India date T360 gives. */
  meeting_date: string;
  t360_number: number | null;
  /** HH:MM:SS or null. */
  start_time: string | null;
  end_time: string | null;
  agenda_url: string | null;
};

/** public.meeting_roles: one role of a T360 meeting. t360_name is admin-only and never leaves the read door. */
export type FakeMeetingRoleRow = {
  id: string;
  t360_role_id: string;
  t360_meeting_id: string;
  role_name: string;
  classification: string | null;
  status: "open" | "booked";
  /** The name as T360 has it; null when open. */
  t360_name: string | null;
  person_id: string | null;
  /** From the T360 history import only (20261226100000_t360_speech_details.sql); missing means null. */
  speech_title?: string | null;
  pathways_path?: string | null;
  pathways_level?: number | null;
  project?: string | null;
};

/** public.meeting_role_slots: a role slot of a website-booked meeting (20261216090000_site_role_booking.sql). */
export type FakeRoleSlotRow = {
  id: string;
  meeting_id: string;
  role_name: string;
  person_id: string | null;
  guest_name: string | null;
  speech_title?: string | null;
  pathways_path?: string | null;
  pathways_level?: number | null;
  project?: string | null;
  minutes_min?: number | null;
  minutes_max?: number | null;
  word?: string | null;
  idiom?: string | null;
  quote?: string | null;
  theme?: string | null;
};

/** private.email_tokens: one stop-link token per person (20261219090000_weekly_emails.sql). */
export type FakeEmailTokenRow = { person_id: string; token: string };

/** public.weekly_email_log: one row per meeting, message and person. */
export type FakeWeeklyLogRow = {
  id: number;
  meeting_id: string;
  message: "roles_open" | "still_open" | "details" | "final_agenda";
  person_id: string;
  status: "sending" | "sent" | "failed";
  error_code: string | null;
  attempts: number;
  updated_at: string;
};

/** public.weekly_email_runs: one row per run of the weekly email job. */
export type FakeWeeklyRunRow = {
  id: number;
  ran_at: string;
  outcome: "ok" | "nothing_due" | "some_failed" | "partial" | "off" | "not_configured" | "failed";
  meeting_number: number | null;
  message: FakeWeeklyLogRow["message"] | null;
  sent: number;
  failed: number;
  error_codes: string[];
};

/** public.member_special_days: birthday and anniversary, day and month only (20261225090000_special_days.sql). */
export type FakeSpecialDaysRow = {
  id: string;
  person_id: string;
  birthday_month: number | null;
  birthday_day: number | null;
  anniversary_month: number | null;
  anniversary_day: number | null;
};

/** public.club_resources: links for members (20261226100000_club_resources.sql). */
export type FakeClubResourceRow = Omit<AdminResource, "sortOrder"> & { sort_order: number };

/** public.table_topics_questions: the club's saved questions (20261226140000_table_topics_questions.sql). */
export type FakeTopicQuestionRow = { id: string; question: string; asked_on: string; added_by: string | null };

/** private.special_day_alerts: one row per India date an alert was due. */
export type FakeSpecialDayAlertRow = { alert_date: string; status: "sending" | "sent" | "failed"; error_code: string | null; updated_at: string };

/** private.flyer_emails: one row per meeting whose flyer email was due (20270101090000_flyer_email.sql). */
export type FakeFlyerEmailRow = { meeting_number: number; status: "sending" | "sent" | "failed"; error_code: string | null; updated_at: string };

/** public.invite_codes: one invite code per person (20261220090000_guest_invites.sql). */
export type FakeInviteCodeRow = { person_id: string; code: string };

/** private.guest_email_tokens: one stop-link token per guest registration. */
export type FakeGuestTokenRow = { registration_id: string; token: string };

/** public.guest_email_log: one row per registration and message. */
export type FakeGuestLogRow = {
  id: number;
  registration_id: string;
  message: "welcome" | "reminder" | "thank_you" | "come_again";
  status: "sending" | "sent" | "failed";
  error_code: string | null;
  attempts: number;
  updated_at: string;
};

/** public.guest_email_runs: one row per run of the guest email job. */
export type FakeGuestRunRow = {
  id: number;
  ran_at: string;
  outcome: FakeWeeklyRunRow["outcome"];
  sent: number;
  failed: number;
  error_codes: string[];
};

/** The T360 sync log: one row per run, good or refused. */
export type FakeT360SyncRunRow = {
  id: number;
  ran_at: string;
  outcome: "ok" | "refused" | "unauthorized";
  meetings: number;
  roles: number;
  error_code: string | null;
};

/** public.site_visits (20261218090000_visitor_stats.sql): no IP address or user agent, ever. */
export type FakeSiteVisitRow = {
  /** ISO UTC */
  occurred_at: string;
  kind: SiteVisitKind;
  visitor_code: string;
  path: string | null;
  referrer_host: string | null;
  source: SourceGroup | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  device: DeviceKind | null;
  country: string | null;
};

export type FakeState = FeedbackFakeTables & MeetingDayFakeTables & {
  guest_registrations: FakeGuestRow[];
  contact_messages: FakeContactRow[];
  form_rate_limits: { form: string; ip_hash: string; created_at: string }[];
  outbox: MailMessage[];
  rsvps: FakeRsvpRow[];
  guestbook_entries: FakeGuestbookRow[];
  meetings: FakeMeetingRow[];
  people: FakePersonRow[];
  meeting_guests: FakeMeetingGuestRow[];
  site_settings: FakeSettingRow[];
  admin_users: FakeAdminRow[];
  mfa_factors: FakeFactorRow[];
  admin_security: FakeAdminSecurity;
  second_step_sessions: FakeCheckedSessionRow[];
  mfa_challenges: FakeChallengeRow[];
  second_step_passed_challenges: FakePassedChallengeRow[];
  second_step_site_tries: FakeCodeTryRow[];
  testimonials: FakeTestimonialRow[];
  awards: FakeAwardRow[];
  milestones: FakeMilestoneRow[];
  faqs: FakeFaqRow[];
  officer_terms: FakeOfficerRow[];
  photos: FakePhotoRow[];
  newsletters: FakeNewsletterRow[];
  storage_objects: FakeStorageObject[];
  storage_tokens: FakeStorageToken[];
  audit_log: FakeAuditRow[];
  t360_meetings: FakeT360MeetingRow[];
  meeting_roles: FakeMeetingRoleRow[];
  t360_sync_runs: FakeT360SyncRunRow[];
  meeting_role_slots: FakeRoleSlotRow[];
  site_visits: FakeSiteVisitRow[];
  email_tokens: FakeEmailTokenRow[];
  weekly_email_log: FakeWeeklyLogRow[];
  weekly_email_runs: FakeWeeklyRunRow[];
  invite_codes: FakeInviteCodeRow[];
  guest_email_tokens: FakeGuestTokenRow[];
  guest_email_log: FakeGuestLogRow[];
  guest_email_runs: FakeGuestRunRow[];
  club_resources: FakeClubResourceRow[];
  table_topics_questions: FakeTopicQuestionRow[];
  member_special_days: FakeSpecialDaysRow[];
  special_day_alerts: FakeSpecialDayAlertRow[];
  flyer_emails: FakeFlyerEmailRow[];
};

export function emptyFakeState(): FakeState {
  return {
    ...emptyFeedbackTables(),
    ...emptyMeetingDayTables(),
    guest_registrations: [],
    contact_messages: [],
    form_rate_limits: [],
    outbox: [],
    rsvps: [],
    guestbook_entries: [],
    meetings: [],
    people: [],
    meeting_guests: [],
    site_settings: [],
    admin_users: [],
    mfa_factors: [],
    admin_security: { second_step_required: false, required_at: null, required_by: null },
    second_step_sessions: [],
    mfa_challenges: [],
    second_step_passed_challenges: [],
    second_step_site_tries: [],
    testimonials: [],
    awards: [],
    milestones: [],
    faqs: [],
    officer_terms: [],
    photos: [],
    newsletters: [],
    storage_objects: [],
    storage_tokens: [],
    audit_log: [],
    t360_meetings: [],
    meeting_roles: [],
    t360_sync_runs: [],
    meeting_role_slots: [],
    site_visits: [],
    email_tokens: [],
    weekly_email_log: [],
    weekly_email_runs: [],
    invite_codes: [],
    guest_email_tokens: [],
    guest_email_log: [],
    guest_email_runs: [],
    club_resources: [],
    table_topics_questions: [],
    member_special_days: [],
    special_day_alerts: [],
    flyer_emails: [],
  };
}

export class FakeStore {
  state: FakeState;

  /**
   * With a file path, every change is also written there for browser tests to read.
   * `seed` fills tables at the start, the way rows already in a database would.
   */
  constructor(
    private readonly file: string | null = null,
    seed: Partial<FakeState> = {},
  ) {
    this.state = { ...emptyFakeState(), ...structuredClone(seed) };
    this.persist();
  }

  /** Written to a temporary file and renamed over the old one, so a test reading the file never sees half of it. */
  persist(): void {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    renameSync(tmp, this.file);
  }
}

// Helpers copied from the migration's private.* functions.

function invalid(field: string): never {
  throw new DoorError("PT400", "invalid_input", field);
}

function btrim(value: string | null): string | null {
  if (value === null) return null;
  const v = value.replace(/^ +| +$/g, "");
  return v === "" ? null : v;
}

function cleanText(value: string | null, field: string, max: number, required: boolean): string | null {
  const v = btrim(value);
  if (v === null && required) invalid(field);
  if (v !== null && [...v].length > max) invalid(field);
  return v;
}

function cleanPhone(value: string | null, field: string, required: boolean): string | null {
  const v = cleanText(value, field, 20, required);
  if (v !== null && !/^\+?[0-9][0-9 ()-]{4,19}$/.test(v)) invalid(field);
  return v;
}

function cleanEmail(value: string | null, field: string, required: boolean): string | null {
  const v = cleanText(value, field, 254, required);
  if (v !== null && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) invalid(field);
  return v;
}

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  return new Date(d.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

export type FakeBackendOptions = {
  store: FakeStore;
  /** The secret the "database" accepts. null means no hash configured. */
  gateSecret: string | null;
  now?: () => Date;
  newId?: () => string;
};

export class FakeFormsBackend implements DoorsBackend {
  /** Shared with the fake admin data (src/lib/admin/fake-data.ts) so admin changes show on public pages. */
  readonly fakeStore: FakeStore;
  private readonly store: FakeStore;
  private readonly gateSecret: string | null;
  private readonly now: () => Date;
  private readonly newId: () => string;

  constructor(options: FakeBackendOptions) {
    this.store = options.store;
    this.fakeStore = options.store;
    this.gateSecret = options.gateSecret;
    this.now = options.now ?? (() => new Date());
    this.newId = options.newId ?? (() => crypto.randomUUID());
  }

  private checkGate(secret: string | null): void {
    if (this.gateSecret === null) throw new DoorError("PT403", "gate_not_configured");
    if (!secret || secret !== this.gateSecret) throw new DoorError("PT403", "gate_rejected");
  }

  private takeRateLimit(form: string, ipHash: string, max: number): void {
    const since = this.now().getTime() - 10 * 60_000;
    const recent = this.store.state.form_rate_limits.filter(
      (r) => r.form === form && r.ip_hash === ipHash && new Date(r.created_at).getTime() > since,
    );
    if (recent.length >= max) throw new DoorError("PT429", "rate_limited");
    this.store.state.form_rate_limits.push({ form, ip_hash: ipHash, created_at: this.now().toISOString() });
  }

  async submitGuestRegistration(a: GuestRegistrationArgs): Promise<string> {
    this.checkGate(a.p_gate_secret);
    const ip = cleanText(a.p_ip_hash, "ip_hash", 128, true)!;
    const name = cleanText(a.p_full_name, "full_name", 100, true)!;
    const phone = cleanPhone(a.p_phone, "phone", true)!;
    const email = cleanEmail(a.p_email, "email", false);
    const heard = cleanText(a.p_heard_from, "heard_from", 100, false);
    if (a.p_visit_date === null) invalid("visit_date");
    const today = indiaDate(this.now());
    if (a.p_visit_date < today || a.p_visit_date > addDays(today, 366)) invalid("visit_date");
    if (a.p_consent !== true) invalid("consent");
    this.takeRateLimit("guest_registration", ip, 5);
    const id = this.newId();
    const s = this.store.state;
    // As the door: a wrong or malformed code is ignored; a stopped email stays stopped.
    const code = a.p_invite_code ?? null;
    const inviter = code !== null && /^[0-9a-f]{16}$/.test(code) ? (s.invite_codes.find((c) => c.code === code)?.person_id ?? null) : null;
    const key = (e: string | null) => (e ?? "").trim().toLowerCase();
    const stopped = email === null ? null : (s.guest_registrations.find((g) => g.emails_stopped_at && key(g.email) === key(email))?.emails_stopped_at ?? null);
    s.guest_registrations.push({
      id,
      full_name: name,
      phone,
      email,
      visit_date: a.p_visit_date,
      heard_from: heard,
      consent_at: this.now().toISOString(),
      alert_status: "pending",
      handled: false,
      created_at: this.now().toISOString(),
      invited_by: inviter,
      email_opt_in_at: a.p_email_opt_in === true && email !== null ? this.now().toISOString() : null,
      stage: "registered",
      emails_stopped_at: stopped,
    });
    s.guest_email_tokens.push({ registration_id: id, token: randomBytes(32).toString("hex") });
    this.store.persist();
    return id;
  }

  async submitContactMessage(a: ContactMessageArgs): Promise<string> {
    this.checkGate(a.p_gate_secret);
    const ip = cleanText(a.p_ip_hash, "ip_hash", 128, true)!;
    const name = cleanText(a.p_full_name, "full_name", 100, true)!;
    const email = cleanEmail(a.p_email, "email", false);
    const phone = cleanPhone(a.p_phone, "phone", false);
    const message = cleanText(a.p_message, "message", 1000, true)!;
    if (email === null && phone === null) invalid("phone_or_email");
    if (a.p_consent !== true) invalid("consent");
    this.takeRateLimit("contact", ip, 5);
    const id = this.newId();
    this.store.state.contact_messages.push({
      id,
      full_name: name,
      email,
      phone,
      message,
      consent_at: this.now().toISOString(),
      alert_status: "pending",
      handled: false,
      created_at: this.now().toISOString(),
    });
    this.store.persist();
    return id;
  }

  async markAlertStatus(a: MarkAlertArgs): Promise<boolean> {
    this.checkGate(a.p_gate_secret);
    if (a.p_status !== "sent" && a.p_status !== "failed") invalid("status");
    let rows: { id: string; alert_status: AlertState }[];
    if (a.p_form === "guest_registration") rows = this.store.state.guest_registrations;
    else if (a.p_form === "contact_message") rows = this.store.state.contact_messages;
    else invalid("form");
    const row = rows.find((r) => r.id === a.p_id);
    if (!row) return false;
    row.alert_status = a.p_status;
    this.store.persist();
    return true;
  }

  async submitRsvp(a: RsvpArgs): Promise<string> {
    this.checkGate(a.p_gate_secret);
    const ip = cleanText(a.p_ip_hash, "ip_hash", 128, true)!;
    const name = cleanText(a.p_full_name, "full_name", 100, true)!;
    const phone = cleanPhone(a.p_phone, "phone", true)!;
    const email = cleanEmail(a.p_email, "email", false);
    if (a.p_attendee_type !== "member" && a.p_attendee_type !== "guest") invalid("attendee_type");
    const type = a.p_attendee_type;
    if (a.p_party_size === null || !Number.isInteger(a.p_party_size) || a.p_party_size < 1 || a.p_party_size > 10) {
      invalid("party_size");
    }
    if (a.p_consent !== true) invalid("consent");
    // only published meetings take RSVPs, and only until they start
    const meeting = this.store.state.meetings.find((m) => m.number === a.p_meeting_number && m.status === "published");
    if (!meeting) invalid("meeting_number");
    if (this.now().getTime() >= Date.parse(meeting.starts_at)) throw new DoorError("PT400", "rsvp_closed", "meeting_number");
    this.takeRateLimit("rsvp", ip, 5);
    const id = this.newId();
    const at = this.now().toISOString();
    this.store.state.rsvps.push({
      id,
      meeting_id: meeting.id,
      full_name: name,
      phone,
      email,
      attendee_type: type,
      party_size: a.p_party_size,
      consent_at: at,
      created_at: at,
    });
    this.store.persist();
    return id;
  }

  async submitGuestbookEntry(a: GuestbookEntryArgs): Promise<string> {
    this.checkGate(a.p_gate_secret);
    const ip = cleanText(a.p_ip_hash, "ip_hash", 128, true)!;
    const name = cleanText(a.p_display_name, "display_name", 100, true)!;
    const message = cleanText(a.p_message, "message", 300, true)!;
    const relation = cleanText(a.p_relation, "relation", 100, false);
    this.takeRateLimit("guestbook", ip, 30);
    const id = this.newId();
    this.store.state.guestbook_entries.push({
      id,
      display_name: name,
      message,
      relation,
      status: "pending",
      created_at: this.now().toISOString(),
    });
    this.store.persist();
    return id;
  }

  async publicGuestbook(limit: number, offset: number): Promise<GuestbookRow[]> {
    const take = Math.min(Math.max(limit ?? 20, 1), 100);
    const skip = Math.max(offset ?? 0, 0);
    return this.store.state.guestbook_entries
      .filter((g) => g.status === "approved")
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .slice(skip, skip + take)
      .map((g) => ({ id: g.id, display_name: g.display_name, message: g.message, relation: g.relation, created_at: g.created_at }));
  }

  /** As public_settings(): only rows with is_public, ordered by key. */
  async publicSettings(): Promise<SettingDoorRow[]> {
    return this.store.state.site_settings
      .filter((s) => s.is_public)
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .map((s) => ({ key: s.key, value: structuredClone(s.value) }));
  }

  /** The meeting's poster as the doors give it: consented, published, in public-media; else nulls. */
  private posterOf(meetingId: string): Pick<MeetingDoorRow, "poster_path" | "poster_alt_text"> {
    const poster = this.store.state.photos
      .filter((ph) => ph.meeting_id === meetingId && ph.kind === "poster" && ph.consent_confirmed && ph.published && ph.storage_path.startsWith("public-media/"))
      .sort((a, b) => a.sort_order - b.sort_order || byText(a.created_at ?? "", b.created_at ?? ""))[0];
    return { poster_path: poster?.storage_path ?? null, poster_alt_text: poster?.alt_text ?? null };
  }

  /** As public_meetings(): published meetings, newest first, no agenda or recap; the public poster, if any. */
  async publicMeetings(): Promise<MeetingDoorRow[]> {
    return this.store.state.meetings
      .filter((m) => m.status === "published")
      .sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at))
      .map((m) => ({
        id: m.id,
        number: m.number,
        title: m.title,
        theme: m.theme,
        starts_at: m.starts_at,
        ends_at: m.ends_at,
        kind: m.kind,
        venue_override: m.venue_override,
        ...this.posterOf(m.id),
      }));
  }

  /** As public_testimonials(): consented, published quotes of public people. */
  async publicTestimonials(): Promise<TestimonialDoorRow[]> {
    const { people } = this.store.state;
    return this.store.state.testimonials
      .filter((t) => t.consent && t.published)
      .flatMap((t) => {
        const p = people.find((x) => x.id === t.person_id && x.consent_profile);
        return p ? [{ t, p }] : [];
      })
      .sort((a, b) => a.t.sort_order - b.t.sort_order)
      .map(({ t, p }) => ({
        id: t.id,
        person_id: p.id,
        full_name: p.full_name,
        photo_path: p.consent_photo && p.photo_path?.startsWith("public-media/") ? p.photo_path : null,
        quote: t.quote,
        sort_order: t.sort_order,
        byline: notBlank(t.byline)?.trim() ?? null,
      }));
  }

  /** As public_meeting(p_number): one published meeting with agenda and recap, else nothing. */
  async publicMeeting(number: number): Promise<MeetingDetailDoorRow | null> {
    const m = this.store.state.meetings.find((x) => x.status === "published" && x.number === number);
    if (!m) return null;
    return {
      id: m.id,
      number: m.number,
      title: m.title,
      theme: m.theme,
      starts_at: m.starts_at,
      ends_at: m.ends_at,
      kind: m.kind,
      venue_override: m.venue_override,
      agenda: structuredClone(m.agenda),
      recap: m.recap ?? null,
      ...this.posterOf(m.id),
      chief_guests: this.guestsOf(m.id),
    };
  }

  /** As the doors' chief guests (private.meeting_guests_json): public people only, masked, by sort_order then name. */
  private guestsOf(meetingId: string): CelebrationGuestJson[] {
    return this.store.state.meeting_guests
      .filter((g) => g.meeting_id === meetingId)
      .flatMap((g) => {
        const p = this.publicPerson(g.person_id);
        return p ? [{ g, p }] : [];
      })
      .sort((a, b) => a.g.sort_order - b.g.sort_order || byText(a.p.full_name, b.p.full_name))
      .map(({ g, p }) => ({
        person_id: p.id,
        full_name: p.full_name,
        role_label: g.role_label,
        bio: p.bio,
        photo_path: p.consent_photo && p.photo_path?.startsWith("public-media/") ? p.photo_path : null,
        phone: p.consent_phone ? p.phone : null,
        email: p.consent_email ? p.email : null,
        message: notBlank(g.message),
      }));
  }

  /** The person when public (consent_profile), as the doors' join does. */
  private publicPerson(id: string): FakePersonRow | undefined {
    return this.store.state.people.find((p) => p.id === id && p.consent_profile);
  }

  private publishedMeetingNumber(id: string | null): number | null {
    if (id === null) return null;
    return this.store.state.meetings.find((m) => m.id === id && m.status === "published")?.number ?? null;
  }

  /**
   * As public_awards(): published awards of public people, newest first; the meeting number only for a published
   * meeting. Then the vote winners of ended published meetings, unless the same award was added by hand.
   */
  async publicAwards(): Promise<AwardDoorRow[]> {
    const { awards, vote_winners, meetings } = this.store.state;
    const byHand = awards
      .filter((a) => a.published)
      .flatMap((a) => {
        const p = this.publicPerson(a.person_id);
        return p ? [{ a, p }] : [];
      })
      .map(({ a, p }) => ({
        id: a.id,
        person_id: p.id,
        full_name: p.full_name,
        category: a.category,
        title: a.title,
        awarded_on: a.awarded_on,
        meeting_number: this.publishedMeetingNumber(a.meeting_id),
      }));
    const won = vote_winners.flatMap((w): AwardDoorRow[] => {
      const p = w.person_id === null ? undefined : this.publicPerson(w.person_id);
      const m = meetings.find((x) => x.id === w.meeting_id && x.status === "published");
      if (!p || !m || !meetingEnded(m, this.now())) return [];
      if (awards.some((a) => a.meeting_id === w.meeting_id && a.person_id === w.person_id && awardVoteCategory(a.title) === w.category)) return [];
      return [{ id: w.id, person_id: p.id, full_name: p.full_name, category: "meeting_award", title: WALL_TITLES[w.category], awarded_on: indiaDate(new Date(m.starts_at)), meeting_number: m.number }];
    });
    return [...byHand, ...won].sort((x, y) => (x.awarded_on < y.awarded_on ? 1 : x.awarded_on > y.awarded_on ? -1 : byText(x.title, y.title)));
  }

  private publicPhoto(id: string | null): FakePhotoRow | undefined {
    if (id === null) return undefined;
    return this.store.state.photos.find((ph) => ph.id === id && ph.consent_confirmed && ph.published && ph.storage_path.startsWith("public-media/"));
  }

  /** As public_milestones(): published milestones, oldest first; a photo only when consented and published. */
  async publicMilestones(): Promise<MilestoneDoorRow[]> {
    return this.store.state.milestones
      .filter((m) => m.published)
      .sort((a, b) => (a.happened_on < b.happened_on ? -1 : a.happened_on > b.happened_on ? 1 : byText(a.title, b.title)))
      .map((m) => {
        const photo = this.publicPhoto(m.photo_id);
        return {
          id: m.id,
          happened_on: m.happened_on,
          title: m.title,
          body: m.body,
          kind: m.kind,
          meeting_number: this.publishedMeetingNumber(m.meeting_id),
          photo_path: photo?.storage_path ?? null,
          photo_alt_text: photo?.alt_text ?? null,
        };
      });
  }

  /** As public_faqs(): published questions by sort_order. */
  async publicFaqs(): Promise<FaqDoorRow[]> {
    return this.store.state.faqs
      .filter((f) => f.published)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((f) => ({ id: f.id, question: f.question, answer: f.answer, sort_order: f.sort_order }));
  }

  /** As public_excom(): terms of public people, newest term first, then sort_order and role; masked by consent. */
  async publicExcom(): Promise<ExcomDoorRow[]> {
    return this.store.state.officer_terms
      .flatMap((t) => {
        const p = this.publicPerson(t.person_id);
        return p ? [{ t, p }] : [];
      })
      .sort((x, y) => byText(y.t.term_label, x.t.term_label) || x.t.sort_order - y.t.sort_order || byText(x.t.role, y.t.role))
      .map(({ t, p }) => ({
        term_label: t.term_label,
        role: t.role,
        sort_order: t.sort_order,
        starts_on: t.starts_on,
        ends_on: t.ends_on,
        person_id: p.id,
        full_name: p.full_name,
        photo_path: p.consent_photo && p.photo_path?.startsWith("public-media/") ? p.photo_path : null,
        phone: p.consent_phone ? p.phone : null,
        email: p.consent_email ? p.email : null,
        note: notBlank(t.note),
      }));
  }

  /** As public_photos(p_meeting_number): consented, published photos in public-media, of published meetings or none. */
  async publicPhotos(meetingNumber: number | null): Promise<PhotoDoorRow[]> {
    const { meetings } = this.store.state;
    return this.store.state.photos
      .filter((ph) => ph.consent_confirmed && ph.published && ph.storage_path.startsWith("public-media/"))
      .flatMap((ph) => {
        const m = ph.meeting_id === null ? null : meetings.find((x) => x.id === ph.meeting_id);
        if (ph.meeting_id !== null && m?.status !== "published") return [];
        if (meetingNumber !== null && m?.number !== meetingNumber) return [];
        return [{ ph, number: m?.number ?? null }];
      })
      .sort((a, b) => a.ph.sort_order - b.ph.sort_order || byText(a.ph.created_at ?? "", b.ph.created_at ?? ""))
      .map(({ ph, number }) => ({
        id: ph.id,
        meeting_number: number,
        storage_path: ph.storage_path,
        caption: ph.caption,
        alt_text: ph.alt_text,
        sort_order: ph.sort_order,
        kind: ph.kind ?? "moment",
      }));
  }

  /** As public_newsletters(): published issues, newest first; a file path only when it is in public-media. */
  async publicNewsletters(): Promise<NewsletterDoorRow[]> {
    const pub = (p: string | null) => (p?.startsWith("public-media/") ? p : null);
    return this.store.state.newsletters
      .filter((n) => n.published)
      .sort((a, b) => b.issue_number - a.issue_number)
      .map((n) => ({ id: n.id, issue_number: n.issue_number, title: n.title, published_on: n.published_on, pdf_path: pub(n.pdf_path), cover_path: pub(n.cover_path) }));
  }

  /**
   * As public_meeting_roles(p_number): the roles of the one T360 meeting on the
   * India date of the published meeting with that number, only when exactly one
   * published meeting and exactly one T360 meeting fall on that date. The site
   * name only for a booked role whose person agreed to be shown; never the T360
   * name. last_synced_at is the newest good sync run.
   */
  async publicMeetingRoles(number: number): Promise<MeetingRoleDoorRow[]> {
    const { meetings, t360_meetings, meeting_roles, t360_sync_runs } = this.store.state;
    const meeting = meetings.find((m) => m.status === "published" && m.number === number);
    // A meeting booked on the website never shows the T360 copy.
    if (!meeting || meeting.role_booking === "site") return [];
    const day = indiaDate(new Date(meeting.starts_at));
    if (meetings.filter((m) => m.status === "published" && indiaDate(new Date(m.starts_at)) === day).length !== 1) return [];
    const matches = t360_meetings.filter((t) => t.meeting_date === day);
    if (matches.length !== 1) return [];
    const [t360] = matches;
    const synced = t360_sync_runs.filter((r) => r.outcome === "ok").map((r) => new Date(r.ran_at).toISOString()).sort().at(-1) ?? null;
    return meeting_roles
      .filter((r) => r.t360_meeting_id === t360.t360_meeting_id)
      .sort((a, b) => byText(a.role_name, b.role_name) || byText(a.t360_role_id, b.t360_role_id))
      .map((r) => ({
        role_name: r.role_name,
        classification: r.classification,
        status: r.status,
        display_name: r.status === "booked" && r.person_id !== null ? (this.publicPerson(r.person_id)?.full_name ?? null) : null,
        agenda_url: t360.agenda_url,
        last_synced_at: synced,
      }));
  }

  /**
   * As public_meeting_slots(p_number): every slot of a published meeting
   * booked on the website. A person's name only with consent_profile,
   * "Guest" for a guest typed by ExCom.
   */
  async publicMeetingSlots(number: number): Promise<SlotDoorRow[]> {
    const meeting = this.store.state.meetings.find((m) => m.status === "published" && m.number === number && m.role_booking === "site");
    if (!meeting) return [];
    return this.store.state.meeting_role_slots
      .filter((s) => s.meeting_id === meeting.id)
      .sort((a, b) => byText(a.role_name, b.role_name) || byText(a.id, b.id))
      .map((s) => ({
        slot_id: s.id,
        role_name: s.role_name,
        status: s.person_id !== null || s.guest_name !== null ? "booked" : "open",
        display_name: s.guest_name !== null ? "Guest" : s.person_id !== null ? (this.publicPerson(s.person_id)?.full_name ?? null) : null,
      }));
  }

  /**
   * As public_meeting_agenda(p_number): a published meeting booked on the
   * website with its agenda plan and every slot with its details, names
   * masked as in publicMeetingSlots; null for any other meeting.
   */
  async publicMeetingAgenda(number: number): Promise<MeetingAgendaDoor | null> {
    const m = this.store.state.meetings.find((x) => x.status === "published" && x.number === number && x.role_booking === "site");
    if (!m) return null;
    const masked = new Map((await this.publicMeetingSlots(number)).map((r) => [r.slot_id, r]));
    const slots = this.store.state.meeting_role_slots
      .filter((s) => s.meeting_id === m.id)
      .sort((a, b) => byText(a.role_name, b.role_name) || byText(a.id, b.id))
      .map((s) => ({
        ...masked.get(s.id)!,
        speech_title: s.speech_title ?? null,
        pathways_path: s.pathways_path ?? null,
        pathways_level: s.pathways_level ?? null,
        project: s.project ?? null,
        minutes_min: s.minutes_min ?? null,
        minutes_max: s.minutes_max ?? null,
        word: s.word ?? null,
        idiom: s.idiom ?? null,
        quote: s.quote ?? null,
        theme: s.theme ?? null,
      }));
    return { number: m.number, title: m.title, theme: m.theme, starts_at: m.starts_at, ends_at: m.ends_at, plan: structuredClone(m.agenda_plan ?? null), slots };
  }

  /** As public_meeting_recap(p_number) (src/lib/recap/fake.ts). */
  async publicMeetingRecap(number: number): Promise<unknown> {
    return fakePublicMeetingRecap(this.store.state, number, this.now());
  }

  /** As record_site_visit: gate, every value checked, 120 page views an hour per visitor code, 600 per IP code. */
  async recordSiteVisit(a: SiteVisitArgs): Promise<boolean> {
    this.checkGate(a.p_gate_secret);
    if (!SITE_VISIT_KINDS.includes(a.p_kind)) invalid("kind");
    if (typeof a.p_visitor_code !== "string" || !/^[0-9a-f]{32}$/.test(a.p_visitor_code)) invalid("visitor_code");
    if ((a.p_kind === "view" && a.p_path === null) || (a.p_path !== null && ([...a.p_path].length > 300 || !VISIT_PATH.test(a.p_path)))) invalid("path");
    if (a.p_referrer_host !== null && (a.p_referrer_host.length > 253 || !VISIT_HOST.test(a.p_referrer_host))) invalid("referrer_host");
    if (a.p_source !== null && !SOURCE_GROUPS.includes(a.p_source)) invalid("source");
    for (const v of [a.p_utm_source, a.p_utm_medium, a.p_utm_campaign]) {
      if (v !== null && ([...v].length < 1 || [...v].length > 100 || UTM_CONTROL.test(v))) invalid("utm");
    }
    if (a.p_device !== null && !DEVICES.includes(a.p_device)) invalid("device");
    if (a.p_country !== null && !/^[A-Z]{2}$/.test(a.p_country)) invalid("country");
    if ((a.p_kind === "view" && a.p_ip_code === null) || (a.p_ip_code !== null && !/^[0-9a-f]{32}$/.test(a.p_ip_code))) invalid("ip_code");
    if (a.p_kind === "view") {
      const since = this.now().getTime() - 3600_000;
      const recent = this.store.state.site_visits.filter(
        (v) => v.visitor_code === a.p_visitor_code && v.kind === "view" && Date.parse(v.occurred_at) > since,
      ).length;
      if (recent >= 120) throw new DoorError("PT429", "rate_limited");
      const fromIp = this.store.state.form_rate_limits.filter(
        (r) => r.form === "site_visit" && r.ip_hash === a.p_ip_code && Date.parse(r.created_at) > since,
      ).length;
      if (fromIp >= 600) throw new DoorError("PT429", "rate_limited");
      this.store.state.form_rate_limits.push({ form: "site_visit", ip_hash: a.p_ip_code!, created_at: this.now().toISOString() });
    }
    this.store.state.site_visits.push({
      occurred_at: this.now().toISOString(),
      kind: a.p_kind,
      visitor_code: a.p_visitor_code,
      path: a.p_path,
      referrer_host: a.p_referrer_host,
      source: a.p_source,
      utm_source: a.p_utm_source,
      utm_medium: a.p_utm_medium,
      utm_campaign: a.p_utm_campaign,
      device: a.p_device,
      country: a.p_country,
    });
    this.store.persist();
    return true;
  }

  /** As weekly_emails_stop: the token is the only key; a change is audited with no actor. */
  async weeklyEmailsStop(token: string | null): Promise<boolean> {
    if (token === null || !/^[0-9a-f]{64}$/.test(token)) return false;
    const row = this.store.state.email_tokens.find((t) => t.token === token);
    const person = row && this.store.state.people.find((p) => p.id === row.person_id);
    if (!person) return false;
    if (person.weekly_emails !== false) {
      person.weekly_emails = false;
      this.store.state.audit_log.push({ actor: null, table_name: "people", row_id: person.id, action: "update", changed_columns: ["weekly_emails"], at: this.now().toISOString() });
      this.store.persist();
    }
    return true;
  }

  /** As guest_emails_stop: every registration with that email (case and spaces ignored), audited with no actor. */
  async guestEmailsStop(token: string | null): Promise<boolean> {
    if (token === null || !/^[0-9a-f]{64}$/.test(token)) return false;
    const s = this.store.state;
    const row = s.guest_email_tokens.find((t) => t.token === token);
    const reg = row && s.guest_registrations.find((g) => g.id === row.registration_id);
    if (!reg) return false;
    const key = (reg.email ?? "").trim().toLowerCase();
    if (key === "") return true;
    for (const g of s.guest_registrations) {
      if ((g.email ?? "").trim().toLowerCase() !== key || g.emails_stopped_at) continue;
      g.emails_stopped_at = this.now().toISOString();
      s.audit_log.push({ actor: null, table_name: "guest_registrations", row_id: g.id, action: "update", changed_columns: ["emails_stopped_at"], at: this.now().toISOString() });
    }
    this.store.persist();
    return true;
  }

  async publicCelebration(): Promise<CelebrationJson | null> {
    const now = this.now().getTime();
    const ends = (m: FakeMeetingRow) => Date.parse(m.ends_at ?? m.starts_at);
    // As the door: meetings that have not ended first (soonest first), then the most recent past one.
    const [m] = this.store.state.meetings
      .filter((x) => x.status === "published" && x.kind === "milestone")
      .sort((a, b) => {
        const pastA = ends(a) < now;
        const pastB = ends(b) < now;
        if (pastA !== pastB) return pastA ? 1 : -1;
        return pastA ? Date.parse(b.starts_at) - Date.parse(a.starts_at) : Date.parse(a.starts_at) - Date.parse(b.starts_at);
      });
    if (!m) return null;
    const guests = this.guestsOf(m.id);
    return {
      id: m.id,
      number: m.number,
      title: m.title,
      theme: m.theme,
      starts_at: m.starts_at,
      ends_at: m.ends_at,
      venue_override: m.venue_override,
      agenda: m.agenda,
      chief_guests: guests,
    };
  }
}

// site_visits checks, as in 20261218090000_visitor_stats.sql
const SITE_VISIT_KINDS: readonly string[] = ["view", "guest_registration", "contact", "rsvp"];
const SOURCE_GROUPS: readonly string[] = ["whatsapp", "google", "linkedin", "instagram", "facebook", "direct", "other"];
const DEVICES: readonly string[] = ["phone", "tablet", "desktop"];
const VISIT_PATH = /^\/[^?#\s\u0000-\u001f\u007f-\u009f]*$/;
const VISIT_HOST = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;
const UTM_CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** As the doors: a message or note that is empty or only spaces, tabs or line breaks is null. */
function notBlank(text: string | null | undefined): string | null {
  return text && /[^ \t\n\r]/.test(text) ? text : null;
}

/** Records alert emails in the fake store. `fail` makes every send throw. */
export class FakeMailTransport implements MailTransport {
  constructor(
    private readonly store: FakeStore,
    private readonly fail = false,
  ) {}

  async send(message: MailMessage): Promise<void> {
    if (this.fail) throw new Error("fake transport failure");
    this.store.state.outbox.push(message);
    this.store.persist();
  }
}
