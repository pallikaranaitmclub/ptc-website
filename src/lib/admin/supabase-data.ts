import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MEDIA_LIMITS } from "@/lib/media/files";
import { joinPath } from "@/lib/media/paths";
import { parseAgendaPlan, type AgendaPlan } from "@/lib/roles/agenda";
import { cleanRoleText } from "@/lib/roles/roles";
import { agendaFromJson } from "./fake-data";
import { holderColumns, newSlotNames } from "./role-slots";
import { checkRange, visitorStatsFromJson } from "./visitors";
import {
  AdminError,
  type AdminAward,
  type AdminRating,
  type AdminSlip,
  type MeetingRoomCode,
  type RatingSummary,
  type AdminFaq,
  type AdminMilestone,
  type AdminNewsletter,
  type AdminPhoto,
  type MediaBucket,
  type NewsletterPatch,
  type PhotoKind,
  type PhotoPatch,
  type StoredFile,
  type UploadTarget,
  type AdminOfficer,
  type AdminTestimonial,
  type AwardInput,
  type FaqInput,
  type MilestoneInput,
  type OfficerInput,
  type TestimonialInput,
  type AdminData,
  type AdminRow,
  type SecondStepState,
  type ContactMessage,
  type DashboardCounts,
  type GuestbookStatus,
  type GuestRegistration,
  type Meeting,
  type MeetingGuest,
  type MeetingInput,
  type Person,
  type PersonInput,
  type Rsvp,
  type Setting,
  type T360Meeting,
  type T360SyncSummary,
  type AdminMeetingRole,
  type AdminRoleSlot,
  type RoleBooking,
  type SlotHolder,
  type VisitorStats,
  type Wish,
  type WeeklyStatus,
} from "./types";
import { specialDaysFromColumns, specialDaysToColumns, type SpecialDays, type SpecialDaysColumns } from "@/lib/special-days/dates";
import type { AdminResource, ResourceInput } from "@/lib/resources/resources";
import { countLog, type WeeklyRunOutcome } from "@/lib/weekly/store";
import type { WeeklyMessage } from "@/lib/weekly/planner";
import { GUEST_MESSAGES, type GuestMessage, type GuestStage } from "@/lib/guests/planner";

/**
 * Admin reads and writes as plain table access through PostgREST, with the
 * anon key and the signed-in admin's own session (the client comes from
 * auth-supabase.ts). RLS (admin_all, is_admin()) decides every row; the
 * service-role key is never used.
 * https://supabase.com/docs/reference/javascript/select
 * https://supabase.com/docs/reference/javascript/upsert
 * Errors: PostgREST passes the Postgres SQLSTATE in `code`
 * (https://docs.postgrest.org/en/stable/references/errors.html).
 */

type PgError = { code?: string; message?: string; details?: string | null } | null;

/** What the two-step sign-in functions answer with PT409 (supabase/migrations/20270102090000_admin_second_step.sql). */
const SECOND_STEP_REFUSALS = new Set(["second_step_already_recorded", "second_step_required", "second_step_not_set_up", "second_step_older_than_admin", "needs_two_confirmed_admins"]);

/** Postgres and PostgREST errors as AdminError, for plain-words messages. */
export function toAdminError(error: PgError): AdminError {
  const code = error?.code ?? "";
  const message = error?.message ?? "";
  if (!code && /^(TimeoutError|AbortError|TypeError)\b/.test(message)) return new AdminError("unavailable");
  if (code === "42501" || code === "PGRST301" || code === "PGRST302") return new AdminError("not_allowed");
  if (code === "23505" && /photos_one_published_poster/.test(message)) return new AdminError("duplicate", "poster");
  if (code === "23505" && /t360_name/.test(`${message} ${error?.details ?? ""}`)) return new AdminError("duplicate", "t360_name");
  if (code === "23505" && /meeting_role_slots_name_key/.test(message)) return new AdminError("duplicate", "role_name");
  if (code === "PT409" && message === "site_bookings_exist") return new AdminError("invalid", "site_bookings_exist");
  if (code === "PT400" && message === "invalid_input") return new AdminError("invalid", error?.details || null);
  if (code === "23505") return new AdminError("duplicate", /number/.test(`${message} ${error?.details ?? ""}`) ? "number" : null);
  if (code === "23503") return new AdminError("not_found", "reference");
  if (code === "PT409" && SECOND_STEP_REFUSALS.has(message)) return new AdminError("second_step", message);
  if (code === "PT409") return new AdminError("public_file");
  if (code === "PT404" && message === "no_confirmed_user") return new AdminError("not_found", "no_confirmed_user");
  if (code === "PT404" && message === "not_an_admin") return new AdminError("not_found", "admin");
  if (code === "P0001" && message === "last_admin") return new AdminError("last_admin");
  if (code === "P0001" && message === "last_confirmed_admin") return new AdminError("last_admin", "confirmed");
  if (code === "23514" && /people_public_photo_needs_consent/.test(message)) return new AdminError("public_file");
  if (code === "23514" || code === "23502" || code === "22001" || code === "22P02" || code === "22007" || code === "22008") {
    return new AdminError("invalid");
  }
  if (code === "PGRST116") return new AdminError("not_found");
  return new AdminError("unexpected", code || null);
}

type StorageErr = { message?: string; status?: number; statusCode?: string | number } | null;

/**
 * Storage API errors as AdminError
 * (https://supabase.com/docs/guides/storage/debugging/error-codes): a policy
 * refusal is 403 "new row violates row-level security policy"; a missing file
 * is 404 / not_found; an existing one 409 / Duplicate.
 */
export function storageError(error: StorageErr): AdminError {
  const status = Number(error?.status ?? error?.statusCode ?? 0);
  const message = error?.message ?? "";
  if (/row-level security|unauthorized|403/i.test(message) || status === 403) return new AdminError("storage_refused");
  if (status === 404 || /not.?found/i.test(message)) return new AdminError("not_found", "file");
  if (status === 409 || /duplicate|already exists/i.test(message)) return new AdminError("duplicate", "file");
  if (/^(TimeoutError|AbortError|TypeError)\b|fetch failed/.test(message)) return new AdminError("unavailable");
  return new AdminError("unexpected", status ? String(status) : null);
}

/** PostgREST: no such function in the schema it serves (the database does not have two-step sign-in yet). */
const isMissingFunction = (error: PgError) => error?.code === "PGRST202";

/**
 * public.admin_second_step_state() for the session of this client: one row
 * about the signed-in login. null when the database does not have the
 * function yet; any other failure throws.
 */
export async function readSecondStepState(db: Pick<SupabaseClient, "rpc">): Promise<SecondStepState | null> {
  const { data, error } = await db.rpc("admin_second_step_state");
  if (error) {
    if (isMissingFunction(error)) return null;
    throw toAdminError(error);
  }
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null | undefined;
  if (!row || typeof row !== "object" || typeof row.listed !== "boolean") throw new AdminError("unexpected", "second_step_state");
  if (!row.listed) return { listed: false, required: false, hasVerifiedFactor: false, confirmed: false, aal2: false, recorded: false, checked: false };
  return {
    listed: true,
    // anything but a clear "false" keeps the requirement on
    required: row.required !== false,
    hasVerifiedFactor: row.has_verified_factor === true,
    confirmed: row.confirmed === true,
    aal2: row.aal2 === true,
    recorded: row.recorded === true,
    // a database that does not return the column yet: null, and the code step is as before
    checked: "checked" in row ? row.checked === true : null,
  };
}

/** public.admin_second_step_begin_try(): counts one code check for the signed-in login. False: 5 already in the last 15 minutes. */
export async function beginSecondStepTry(db: Pick<SupabaseClient, "rpc">, gate: string): Promise<boolean> {
  const { data, error } = await db.rpc("admin_second_step_begin_try", { p_gate: gate });
  if (error) throw toAdminError(error);
  if (typeof data !== "boolean") throw new AdminError("unexpected", "second_step_begin_try");
  return data;
}

/**
 * public.admin_second_step_passed(): called after Supabase Auth accepted the
 * code, with the session's new token. Takes back the counted try; with
 * markSession it also records this session as one the website checked.
 */
export async function secondStepPassed(db: Pick<SupabaseClient, "rpc">, gate: string, markSession: boolean, challengeId: string): Promise<void> {
  const { error } = await db.rpc("admin_second_step_passed", { p_gate: gate, p_mark_session: markSession, p_challenge_id: challengeId });
  if (error) throw toAdminError(error);
}

/** public.admin_confirm_own_second_step(): records the signed-in admin's own authenticator app. */
export async function confirmOwnSecondStep(db: Pick<SupabaseClient, "rpc">): Promise<void> {
  const { error } = await db.rpc("admin_confirm_own_second_step");
  if (error) throw toAdminError(error);
}

function check<T>(result: { data: T; error: PgError }): T {
  if (result.error) throw toAdminError(result.error);
  return result.data;
}

const LIST_LIMIT = 500;
/** The write door allows 10 meetings of at most 80 roles each. */
const ROLE_LIST_LIMIT = 800;

type GuestRow = {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  visit_date: string;
  heard_from: string | null;
  alert_status: GuestRegistration["alertStatus"];
  handled: boolean;
  created_at: string;
  invited_by: string | null;
  email_opt_in_at: string | null;
  stage: GuestStage;
  came_on: string | null;
  came_again_on: string | null;
  joined_on: string | null;
  emails_stopped_at: string | null;
  inviter: { full_name: string } | null;
  guest_email_log: { message: GuestMessage; status: string }[] | null;
};

const GUEST_COLUMNS_BEFORE_INVITES = "id, full_name, phone, email, visit_date, heard_from, alert_status, handled, created_at";
const GUEST_COLUMNS = `${GUEST_COLUMNS_BEFORE_INVITES}, invited_by, email_opt_in_at, stage, came_on, came_again_on, joined_on, emails_stopped_at, inviter:people!guest_registrations_invited_by_fkey(full_name), guest_email_log(message, status)`;

/** The column each stage's date goes in. */
export const STAGE_DATE_COLUMN: Record<GuestStage, "came_on" | "came_again_on" | "joined_on" | null> = {
  registered: null,
  came: "came_on",
  came_again: "came_again_on",
  joined: "joined_on",
};

type RsvpRow = {
  id: string;
  meeting_id: string;
  full_name: string;
  phone: string;
  email: string | null;
  attendee_type: Rsvp["attendeeType"];
  party_size: number;
  created_at: string;
  meetings: { number: number; title: string; starts_at: string } | null;
};

type MessageRow = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  message: string;
  alert_status: ContactMessage["alertStatus"];
  handled: boolean;
  created_at: string;
};

type WishRow = {
  id: string;
  display_name: string;
  message: string;
  relation: string | null;
  status: GuestbookStatus;
  created_at: string;
  reviewed_at: string | null;
};

type MeetingRow = {
  id: string;
  number: number;
  title: string;
  theme: string | null;
  starts_at: string;
  ends_at: string | null;
  status: Meeting["status"];
  kind: Meeting["kind"];
  agenda: unknown;
  recap: string | null;
  venue_override: string | null;
};

type PersonRow = {
  id: string;
  full_name: string;
  kind: Person["kind"];
  bio: string | null;
  phone: string | null;
  email: string | null;
  photo_path: string | null;
  consent_profile: boolean;
  consent_photo: boolean;
  consent_phone: boolean;
  consent_email: boolean;
  t360_name: string | null;
};

type T360MeetingRow = {
  t360_meeting_id: string;
  meeting_date: string;
  t360_number: number | null;
  start_time: string | null;
  end_time: string | null;
  agenda_url: string | null;
};

type MeetingRoleRow = {
  id: string;
  t360_role_id: string;
  t360_meeting_id: string;
  role_name: string;
  classification: string | null;
  status: AdminMeetingRole["status"];
  t360_name: string | null;
  person_id: string | null;
  people: { full_name: string } | null;
};

const T360_MEETING_COLUMNS = "t360_meeting_id, meeting_date, t360_number, start_time, end_time, agenda_url";
const MEETING_ROLE_COLUMNS = "id, t360_role_id, t360_meeting_id, role_name, classification, status, t360_name, person_id, people(full_name)";

const iso = (v: string) => new Date(Date.parse(v)).toISOString();

const SLOT_COLUMNS =
  "id, meeting_id, role_name, person_id, guest_name, speech_title, pathways_path, pathways_level, project, minutes_min, minutes_max, word, idiom, quote, theme, people(full_name)";
type SlotRow = {
  id: string;
  meeting_id: string;
  role_name: string;
  person_id: string | null;
  guest_name: string | null;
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
  people: { full_name: string } | null;
};
const toSlot = (r: SlotRow): AdminRoleSlot => ({
  id: r.id,
  meetingId: r.meeting_id,
  roleName: r.role_name,
  personId: r.person_id,
  personName: r.people?.full_name ?? null,
  guestName: r.guest_name,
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
});

const toWish = (w: WishRow): Wish => ({
  id: w.id,
  displayName: w.display_name,
  message: w.message,
  relation: w.relation,
  status: w.status,
  createdAt: iso(w.created_at),
  reviewedAt: w.reviewed_at ? iso(w.reviewed_at) : null,
});

const toMeeting = (m: MeetingRow): Meeting => ({
  id: m.id,
  number: m.number,
  title: m.title,
  theme: m.theme,
  startsAt: iso(m.starts_at),
  endsAt: m.ends_at ? iso(m.ends_at) : null,
  status: m.status,
  kind: m.kind,
  agenda: agendaFromJson(m.agenda),
  recap: m.recap,
  venueOverride: m.venue_override,
});

const toPerson = (p: PersonRow): Person => ({
  id: p.id,
  fullName: p.full_name,
  kind: p.kind,
  bio: p.bio,
  phone: p.phone,
  email: p.email,
  photoPath: p.photo_path,
  consentProfile: p.consent_profile,
  consentPhoto: p.consent_photo,
  consentPhone: p.consent_phone,
  consentEmail: p.consent_email,
  t360Name: p.t360_name ?? null,
});

type AwardRow = {
  id: string;
  person_id: string;
  meeting_id: string | null;
  category: AdminAward["category"];
  title: string;
  awarded_on: string;
  published: boolean;
  people: { full_name: string } | null;
  meetings: { number: number } | null;
};

type MilestoneRow = {
  id: string;
  happened_on: string;
  title: string;
  body: string | null;
  kind: string;
  meeting_id: string | null;
  published: boolean;
  meetings: { number: number } | null;
};

type FaqRow = { id: string; question: string; answer: string; sort_order: number; published: boolean };

type TestimonialRow = {
  id: string;
  person_id: string;
  quote: string;
  byline: string | null;
  consent: boolean;
  published: boolean;
  sort_order: number;
  people: { full_name: string } | null;
};

type OfficerRow = {
  id: string;
  person_id: string;
  role: string;
  term_label: string;
  sort_order: number;
  note: string | null;
  people: { full_name: string } | null;
};

const AWARD_COLUMNS = "id, person_id, meeting_id, category, title, awarded_on, published, people(full_name), meetings(number)";
const MILESTONE_COLUMNS = "id, happened_on, title, body, kind, meeting_id, published, meetings(number)";
type ResourceRow = Omit<AdminResource, "sortOrder"> & { sort_order: number };

const RESOURCE_COLUMNS = "id, category, title, url, note, sort_order, published";

const FAQ_COLUMNS = "id, question, answer, sort_order, published";
const TESTIMONIAL_COLUMNS = "id, person_id, quote, byline, consent, published, sort_order, people(full_name)";
const OFFICER_COLUMNS = "id, person_id, role, term_label, sort_order, note, people(full_name)";

const toAward = (a: AwardRow): AdminAward => ({
  id: a.id,
  personId: a.person_id,
  personName: a.people?.full_name ?? null,
  meetingId: a.meeting_id,
  meetingNumber: a.meetings?.number ?? null,
  category: a.category,
  title: a.title,
  awardedOn: a.awarded_on,
  published: a.published,
});

const toMilestone = (m: MilestoneRow): AdminMilestone => ({
  id: m.id,
  happenedOn: m.happened_on,
  title: m.title,
  body: m.body,
  kind: m.kind,
  meetingId: m.meeting_id,
  meetingNumber: m.meetings?.number ?? null,
  published: m.published,
});

const toFaq = (f: FaqRow): AdminFaq => ({ id: f.id, question: f.question, answer: f.answer, sortOrder: f.sort_order, published: f.published });

const toResource = ({ sort_order, ...r }: ResourceRow): AdminResource => ({ ...r, sortOrder: sort_order });

const toTestimonial = (t: TestimonialRow): AdminTestimonial => ({
  id: t.id,
  personId: t.person_id,
  personName: t.people?.full_name ?? null,
  quote: t.quote,
  byline: t.byline ?? null,
  consent: t.consent,
  published: t.published,
  sortOrder: t.sort_order,
});

const toOfficer = (o: OfficerRow): AdminOfficer => ({
  id: o.id,
  personId: o.person_id,
  personName: o.people?.full_name ?? null,
  role: o.role,
  termLabel: o.term_label,
  sortOrder: o.sort_order,
  note: o.note,
});

type ClubTable = "awards" | "milestones" | "faqs" | "testimonials" | "officer_terms" | "club_resources";

type PhotoRow = {
  id: string;
  meeting_id: string | null;
  storage_path: string;
  caption: string | null;
  alt_text: string | null;
  consent_confirmed: boolean;
  published: boolean;
  sort_order: number;
  created_at: string;
  kind: PhotoKind;
  meetings: { number: number; starts_at: string } | null;
};

type NewsletterRow = {
  id: string;
  issue_number: number;
  title: string;
  published_on: string | null;
  pdf_path: string | null;
  cover_path: string | null;
  published: boolean;
};

const PHOTO_COLUMNS = "id, meeting_id, storage_path, caption, alt_text, consent_confirmed, published, sort_order, created_at, kind, meetings(number, starts_at)";
const NEWSLETTER_COLUMNS = "id, issue_number, title, published_on, pdf_path, cover_path, published";

const toPhoto = (p: PhotoRow): AdminPhoto => ({
  id: p.id,
  meetingId: p.meeting_id,
  meetingNumber: p.meetings?.number ?? null,
  storagePath: p.storage_path,
  caption: p.caption,
  altText: p.alt_text,
  consentConfirmed: p.consent_confirmed,
  published: p.published,
  sortOrder: p.sort_order,
  createdAt: iso(p.created_at),
  kind: p.kind ?? "moment",
});

const toNewsletter = (n: NewsletterRow): AdminNewsletter => ({
  id: n.id,
  issueNumber: n.issue_number,
  title: n.title,
  publishedOn: n.published_on,
  pdfPath: n.pdf_path,
  coverPath: n.cover_path,
  published: n.published,
});

function photoValues(p: PhotoPatch): Record<string, unknown> {
  const v: Record<string, unknown> = {};
  if (p.storagePath !== undefined) v.storage_path = p.storagePath;
  if (p.caption !== undefined) v.caption = p.caption;
  if (p.altText !== undefined) v.alt_text = p.altText;
  if (p.consentConfirmed !== undefined) v.consent_confirmed = p.consentConfirmed;
  if (p.published !== undefined) v.published = p.published;
  if (p.sortOrder !== undefined) v.sort_order = p.sortOrder;
  if (p.kind !== undefined) v.kind = p.kind;
  return v;
}

function newsletterValues(n: NewsletterPatch): Record<string, unknown> {
  const v: Record<string, unknown> = {};
  if (n.issueNumber !== undefined) v.issue_number = n.issueNumber;
  if (n.title !== undefined) v.title = n.title;
  if (n.publishedOn !== undefined) v.published_on = n.publishedOn;
  if (n.pdfPath !== undefined) v.pdf_path = n.pdfPath;
  if (n.coverPath !== undefined) v.cover_path = n.coverPath;
  if (n.published !== undefined) v.published = n.published;
  return v;
}

const MEETING_COLUMNS = "id, number, title, theme, starts_at, ends_at, status, kind, agenda, recap, venue_override";
const PERSON_COLUMNS = "id, full_name, kind, bio, phone, email, photo_path, consent_profile, consent_photo, consent_phone, consent_email, t360_name";

export class SupabaseAdminData implements AdminData {
  constructor(
    private readonly db: SupabaseClient,
    /** The signed-in admin; written as added_by (the policy checks it). */
    private readonly userId: string,
  ) {}

  async isAdmin(): Promise<boolean> {
    const { data, error } = await this.db.rpc("is_admin");
    if (error) throw toAdminError(error);
    return data === true;
  }

  /** Rows where `column` equals `value`, counted by the database (no rows sent). */
  private async count(table: string, column: string, value: string | boolean): Promise<number> {
    const { count, error } = await this.db.from(table).select("id", { count: "exact", head: true }).eq(column, value);
    if (error) throw toAdminError(error);
    return count ?? 0;
  }

  async counts(): Promise<DashboardCounts> {
    const [pendingWishes, newGuests, newMessages] = await Promise.all([
      this.count("guestbook_entries", "status", "pending"),
      this.count("guest_registrations", "handled", false),
      this.count("contact_messages", "handled", false),
    ]);
    return { pendingWishes, newGuests, newMessages };
  }

  async listGuestRegistrations(): Promise<GuestRegistration[]> {
    const read = (columns: string) => this.db.from("guest_registrations").select(columns).order("created_at", { ascending: false }).limit(LIST_LIMIT);
    let result = await read(GUEST_COLUMNS);
    // Deploy order: until migration 20261220090000 is applied the new columns
    // (42703) and the inviter and log links (PGRST200) are missing. Show the
    // list as before rather than an error.
    if (result.error && (result.error.code === "42703" || result.error.code === "PGRST200")) result = await read(GUEST_COLUMNS_BEFORE_INVITES);
    const rows = check(result) as unknown as GuestRow[];
    return rows.map((g) => ({
      id: g.id,
      fullName: g.full_name,
      phone: g.phone,
      email: g.email,
      visitDate: g.visit_date,
      heardFrom: g.heard_from,
      alertStatus: g.alert_status,
      handled: g.handled,
      createdAt: iso(g.created_at),
      invitedBy: g.invited_by ? { id: g.invited_by, name: g.inviter?.full_name ?? "A member" } : null,
      stage: g.stage ?? "registered",
      cameOn: g.came_on ?? null,
      cameAgainOn: g.came_again_on ?? null,
      joinedOn: g.joined_on ?? null,
      emailOptIn: g.email_opt_in_at !== null && g.email_opt_in_at !== undefined,
      emailsStopped: g.emails_stopped_at !== null && g.emails_stopped_at !== undefined,
      emailsSent: GUEST_MESSAGES.filter((m) => (g.guest_email_log ?? []).some((l) => l.message === m && l.status === "sent")),
    }));
  }

  async setGuestStage(id: string, stage: GuestStage, date: string): Promise<void> {
    const column = STAGE_DATE_COLUMN[stage];
    const payload = column ? { stage, [column]: date } : { stage };
    const rows = check(await this.db.from("guest_registrations").update(payload).eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
  }

  private async setHandled(table: string, id: string, handled: boolean): Promise<void> {
    const rows = check(await this.db.from(table).update({ handled }).eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
  }

  setGuestHandled(id: string, handled: boolean): Promise<void> {
    return this.setHandled("guest_registrations", id, handled);
  }

  async deleteGuest(id: string): Promise<void> {
    const rows = check(await this.db.from("guest_registrations").delete().eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
  }

  // Meeting feedback and voting: RLS lets admins read and delete slips and ratings (deletes audited by the database).

  async ratingSummary(): Promise<RatingSummary[]> {
    type Row = { meeting_id: string; meeting_number: number; meeting_title: string; starts_at: string; ratings: number | string; average_stars: number | string; member_ratings: number | string; guest_ratings: number | string };
    const rows = check(await this.db.rpc("admin_meeting_rating_summary")) as Row[] | null;
    return (rows ?? []).map((r) => ({
      meetingId: r.meeting_id,
      meetingNumber: r.meeting_number,
      meetingTitle: r.meeting_title,
      startsAt: new Date(r.starts_at).toISOString(),
      ratings: Number(r.ratings),
      averageStars: Number(r.average_stars),
      memberRatings: Number(r.member_ratings),
      guestRatings: Number(r.guest_ratings),
    }));
  }

  async listFeedback(meetingId: string | null): Promise<{ ratings: AdminRating[]; slips: AdminSlip[] }> {
    type RatingRow = { id: string; meeting_id: string; stars: number; enjoyed: string | null; improve: string | null; come_again: AdminRating["comeAgain"]; name: string | null; is_member: boolean; created_at: string; meetings: { number: number } | null };
    type SlipRow = { id: string; meeting_id: string; went_well: string | null; try_next: string | null; writer_name: string | null; created_at: string; meetings: { number: number } | null; people: { full_name: string } | null };
    let ratingsQuery = this.db.from("meeting_ratings").select("id, meeting_id, stars, enjoyed, improve, come_again, name, is_member, created_at, meetings(number)");
    let slipsQuery = this.db.from("feedback_slips").select("id, meeting_id, went_well, try_next, writer_name, created_at, meetings(number), people(full_name)");
    if (meetingId) {
      ratingsQuery = ratingsQuery.eq("meeting_id", meetingId);
      slipsQuery = slipsQuery.eq("meeting_id", meetingId);
    }
    const [ratings, slips] = await Promise.all([
      ratingsQuery.order("created_at", { ascending: false }).limit(LIST_LIMIT),
      slipsQuery.order("created_at", { ascending: false }).limit(LIST_LIMIT),
    ]);
    return {
      ratings: ((check(ratings) ?? []) as unknown as RatingRow[]).map((r) => ({
        id: r.id, meetingId: r.meeting_id, meetingNumber: r.meetings?.number ?? null, stars: r.stars, enjoyed: r.enjoyed, improve: r.improve,
        comeAgain: r.come_again, name: r.name, isMember: r.is_member, createdAt: new Date(r.created_at).toISOString(),
      })),
      slips: ((check(slips) ?? []) as unknown as SlipRow[]).map((x) => ({
        id: x.id, meetingId: x.meeting_id, meetingNumber: x.meetings?.number ?? null, speakerName: x.people?.full_name ?? null,
        wentWell: x.went_well, tryNext: x.try_next, writerName: x.writer_name, createdAt: new Date(x.created_at).toISOString(),
      })),
    };
  }

  private async removeFeedback(table: "feedback_slips" | "meeting_ratings", id: string): Promise<void> {
    const rows = check(await this.db.from(table).delete().eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
  }

  deleteFeedbackSlip(id: string): Promise<void> {
    return this.removeFeedback("feedback_slips", id);
  }

  deleteMeetingRating(id: string): Promise<void> {
    return this.removeFeedback("meeting_ratings", id);
  }

  async meetingRoomCodes(): Promise<MeetingRoomCode[]> {
    type Row = { meeting_id: string; code: string; meetings: { number: number; starts_at: string; status: string } | null };
    const rows = check(await this.db.from("meeting_rooms").select("meeting_id, code, meetings!inner(number, starts_at, status)").eq("meetings.status", "published").limit(LIST_LIMIT)) as unknown as Row[];
    return (rows ?? []).flatMap((r) => (r.meetings ? [{ meetingId: r.meeting_id, number: r.meetings.number, startsAt: new Date(r.meetings.starts_at).toISOString(), code: r.code }] : []));
  }

  async listRsvps(): Promise<Rsvp[]> {
    const rows = check(
      await this.db
        .from("rsvps")
        .select("id, meeting_id, full_name, phone, email, attendee_type, party_size, created_at, meetings(number, title, starts_at)")
        .order("created_at", { ascending: false })
        .limit(LIST_LIMIT),
    ) as unknown as RsvpRow[];
    return rows.map((r) => ({
      id: r.id,
      meetingId: r.meeting_id,
      meetingNumber: r.meetings?.number ?? null,
      meetingTitle: r.meetings?.title ?? null,
      meetingStartsAt: r.meetings ? iso(r.meetings.starts_at) : null,
      fullName: r.full_name,
      phone: r.phone,
      email: r.email,
      attendeeType: r.attendee_type,
      partySize: r.party_size,
      createdAt: iso(r.created_at),
    }));
  }

  async listContactMessages(): Promise<ContactMessage[]> {
    const rows = check(
      await this.db
        .from("contact_messages")
        .select("id, full_name, email, phone, message, alert_status, handled, created_at")
        .order("created_at", { ascending: false })
        .limit(LIST_LIMIT),
    ) as MessageRow[];
    return rows.map((m) => ({
      id: m.id,
      fullName: m.full_name,
      email: m.email,
      phone: m.phone,
      message: m.message,
      alertStatus: m.alert_status,
      handled: m.handled,
      createdAt: iso(m.created_at),
    }));
  }

  setMessageHandled(id: string, handled: boolean): Promise<void> {
    return this.setHandled("contact_messages", id, handled);
  }

  async listWishes(status: GuestbookStatus): Promise<Wish[]> {
    const rows = check(
      await this.db
        .from("guestbook_entries")
        .select("id, display_name, message, relation, status, created_at, reviewed_at")
        .eq("status", status)
        .order("created_at", { ascending: status === "pending" })
        .limit(LIST_LIMIT),
    ) as WishRow[];
    return rows.map(toWish);
  }

  async setWishStatus(id: string, status: GuestbookStatus): Promise<Wish> {
    // reviewed_by and reviewed_at are set by the database trigger
    const rows = check(
      await this.db
        .from("guestbook_entries")
        .update({ status })
        .eq("id", id)
        .select("id, display_name, message, relation, status, created_at, reviewed_at"),
    ) as WishRow[];
    if (rows.length === 0) throw new AdminError("not_found");
    return toWish(rows[0]);
  }

  async listMeetings(): Promise<Meeting[]> {
    const rows = check(await this.db.from("meetings").select(MEETING_COLUMNS).order("starts_at", { ascending: false }).limit(LIST_LIMIT)) as MeetingRow[];
    return rows.map(toMeeting);
  }

  async getMeeting(id: string): Promise<Meeting | null> {
    const row = check(await this.db.from("meetings").select(MEETING_COLUMNS).eq("id", id).maybeSingle()) as MeetingRow | null;
    return row ? toMeeting(row) : null;
  }

  async saveMeeting(id: string | null, m: MeetingInput): Promise<string> {
    const values = {
      number: m.number,
      title: m.title,
      theme: m.theme,
      starts_at: m.startsAt,
      ends_at: m.endsAt,
      status: m.status,
      kind: m.kind,
      agenda: m.agenda,
      recap: m.recap,
      venue_override: m.venueOverride,
    };
    if (id === null) {
      const row = check(await this.db.from("meetings").insert(values).select("id").single()) as { id: string };
      return row.id;
    }
    const rows = check(await this.db.from("meetings").update(values).eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
    return id;
  }

  async listMeetingGuests(meetingId: string): Promise<MeetingGuest[]> {
    const rows = check(
      await this.db.from("meeting_guests").select("person_id, role_label, sort_order, message").eq("meeting_id", meetingId).order("sort_order"),
    ) as { person_id: string; role_label: string; message: string | null }[];
    return rows.map((r) => ({ personId: r.person_id, roleLabel: r.role_label, message: r.message }));
  }

  async setMeetingGuests(meetingId: string, guests: MeetingGuest[]): Promise<void> {
    // Keep rows that stay (upsert on the unique pair), then remove the rest.
    if (guests.length > 0) {
      check(
        await this.db.from("meeting_guests").upsert(
          guests.map((g, i) => ({ meeting_id: meetingId, person_id: g.personId, role_label: g.roleLabel, sort_order: i, message: g.message })),
          { onConflict: "meeting_id,person_id" },
        ),
      );
    }
    let del = this.db.from("meeting_guests").delete().eq("meeting_id", meetingId);
    if (guests.length > 0) del = del.not("person_id", "in", `(${guests.map((g) => g.personId).join(",")})`);
    check(await del);
  }

  async listPeople(): Promise<Person[]> {
    const rows = check(await this.db.from("people").select(PERSON_COLUMNS).order("full_name").limit(LIST_LIMIT)) as PersonRow[];
    return rows.map(toPerson);
  }

  async getPerson(id: string): Promise<Person | null> {
    const row = check(await this.db.from("people").select(PERSON_COLUMNS).eq("id", id).maybeSingle()) as PersonRow | null;
    return row ? toPerson(row) : null;
  }

  async savePerson(id: string | null, p: PersonInput): Promise<string> {
    const values = {
      full_name: p.fullName,
      kind: p.kind,
      bio: p.bio,
      phone: p.phone,
      email: p.email,
      consent_profile: p.consentProfile,
      consent_photo: p.consentPhoto,
      consent_phone: p.consentPhone,
      consent_email: p.consentEmail,
      // left out when the caller does not show the field, so it is never cleared by accident
      ...(p.t360Name !== undefined && { t360_name: p.t360Name }),
      ...(p.photoPath !== undefined && { photo_path: p.photoPath }),
    };
    if (id === null) {
      const row = check(await this.db.from("people").insert(values).select("id").single()) as { id: string };
      return row.id;
    }
    const rows = check(await this.db.from("people").update(values).eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
    return id;
  }

  async listT360Meetings(): Promise<T360Meeting[]> {
    const rows = check(await this.db.from("t360_meetings").select(T360_MEETING_COLUMNS).order("meeting_date").limit(LIST_LIMIT)) as T360MeetingRow[];
    return rows.map((m) => ({
      t360MeetingId: m.t360_meeting_id,
      meetingDate: m.meeting_date,
      number: m.t360_number,
      startTime: m.start_time,
      endTime: m.end_time,
      agendaUrl: m.agenda_url,
    }));
  }

  async listMeetingRoles(t360MeetingIds: readonly string[]): Promise<AdminMeetingRole[]> {
    if (t360MeetingIds.length === 0) return [];
    const rows = check(await this.db.from("meeting_roles").select(MEETING_ROLE_COLUMNS).in("t360_meeting_id", [...t360MeetingIds]).limit(ROLE_LIST_LIMIT)) as unknown as MeetingRoleRow[];
    return rows.map((r) => ({
      id: r.id,
      t360RoleId: r.t360_role_id,
      t360MeetingId: r.t360_meeting_id,
      roleName: r.role_name,
      classification: r.classification,
      status: r.status,
      t360Name: r.t360_name,
      personId: r.person_id,
      personName: r.people?.full_name ?? null,
    }));
  }

  async roleSlots(meetingId: string): Promise<{ roleBooking: RoleBooking; slots: AdminRoleSlot[] }> {
    const [meeting, slots] = await Promise.all([
      this.db.from("meetings").select("role_booking").eq("id", meetingId).maybeSingle(),
      this.db.from("meeting_role_slots").select(SLOT_COLUMNS).eq("meeting_id", meetingId).order("created_at").order("role_name").limit(LIST_LIMIT),
    ]);
    const m = check(meeting) as { role_booking: RoleBooking } | null;
    return { roleBooking: m?.role_booking ?? "t360", slots: (check(slots) as unknown as SlotRow[]).map(toSlot) };
  }

  async addRoleSlots(meetingId: string, names: string[]): Promise<void> {
    const { slots } = await this.roleSlots(meetingId);
    const todo = newSlotNames(slots.map((s) => s.roleName), names);
    if (todo.length === 0) return;
    check(await this.db.from("meeting_role_slots").insert(todo.map((role_name) => ({ meeting_id: meetingId, role_name }))));
  }

  async renameRoleSlot(id: string, name: string): Promise<void> {
    const rows = check(await this.db.from("meeting_role_slots").update({ role_name: cleanRoleText(name) }).eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
  }

  async removeRoleSlot(id: string): Promise<void> {
    const rows = check(await this.db.from("meeting_role_slots").delete().eq("id", id).is("person_id", null).is("guest_name", null).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("invalid", "slot_booked");
  }

  async assignRoleSlot(id: string, holder: SlotHolder): Promise<void> {
    const values = holderColumns(holder);
    const rows = check(await this.db.from("meeting_role_slots").update(values).eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
  }

  async setRoleBooking(meetingId: string, mode: RoleBooking): Promise<void> {
    const rows = check(await this.db.from("meetings").update({ role_booking: mode }).eq("id", meetingId).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
  }

  async getAgendaPlan(meetingId: string): Promise<AgendaPlan | null> {
    const row = check(await this.db.from("meetings").select("agenda_plan").eq("id", meetingId).maybeSingle()) as { agenda_plan: unknown } | null;
    const parsed = parseAgendaPlan(row?.agenda_plan ?? null);
    return parsed.ok ? parsed.plan : null;
  }

  async saveAgendaPlan(meetingId: string, plan: AgendaPlan | null): Promise<void> {
    const rows = check(await this.db.from("meetings").update({ agenda_plan: plan }).eq("id", meetingId).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
  }

  async t360SyncSummary(): Promise<T360SyncSummary> {
    const hourAgo = new Date(Date.now() - 3600_000).toISOString();
    const [ok, last, wrong] = await Promise.all([
      this.db.from("t360_sync_runs").select("ran_at").eq("outcome", "ok").order("ran_at", { ascending: false }).limit(1),
      // wrong-secret calls can come from anyone with the public key: never the last run
      this.db.from("t360_sync_runs").select("ran_at, outcome, error_code").neq("outcome", "unauthorized").order("ran_at", { ascending: false }).limit(1),
      this.db.from("t360_sync_runs").select("id", { count: "exact", head: true }).eq("outcome", "unauthorized").gt("ran_at", hourAgo),
    ]);
    const okRow = (check(ok) as { ran_at: string }[])[0];
    const lastRow = (check(last) as { ran_at: string; outcome: "ok" | "refused"; error_code: string | null }[])[0];
    check(wrong);
    return {
      lastOkAt: okRow ? iso(okRow.ran_at) : null,
      lastRun: lastRow ? { ranAt: iso(lastRow.ran_at), outcome: lastRow.outcome, errorCode: lastRow.error_code } : null,
      wrongSecretLastHour: wrong.count ?? 0,
    };
  }

  async weeklyStatus(meetingId: string | null, now: Date): Promise<WeeklyStatus> {
    const [runs, log, off] = await Promise.all([
      this.db.from("weekly_email_runs").select("ran_at, outcome, meeting_number, message, sent, failed, error_codes").order("ran_at", { ascending: false }).limit(1),
      meetingId ? this.db.from("weekly_email_log").select("message, status, updated_at").eq("meeting_id", meetingId) : Promise.resolve({ data: [], error: null }),
      this.db.from("people").select("id").eq("weekly_emails", false),
    ]);
    type RunRow = { ran_at: string; outcome: WeeklyRunOutcome; meeting_number: number | null; message: WeeklyMessage | null; sent: number; failed: number; error_codes: string[] | null };
    const last = (check(runs) as RunRow[])[0];
    return {
      lastRun: last
        ? { ranAt: iso(last.ran_at), outcome: last.outcome, meetingNumber: last.meeting_number, message: last.message, sent: last.sent, failed: last.failed, codes: last.error_codes ?? [] }
        : null,
      counts: countLog(
        (check(log) as { message: WeeklyMessage; status: string; updated_at: string }[]).map((r) => ({ message: r.message, status: r.status, updatedAt: iso(r.updated_at) })),
        now,
      ),
      emailsOff: (check(off) as { id: string }[]).map((r) => r.id),
    };
  }

  async weeklyTestSlot(): Promise<boolean> {
    return check(await this.db.rpc("admin_weekly_test_slot")) === true;
  }

  async listSpecialDays(): Promise<{ personId: string; days: SpecialDays }[]> {
    const rows = check(
      await this.db.from("member_special_days").select("person_id, birthday_month, birthday_day, anniversary_month, anniversary_day"),
    ) as (SpecialDaysColumns & { person_id: string })[];
    return rows.map((r) => ({ personId: r.person_id, days: specialDaysFromColumns(r) }));
  }

  async saveSpecialDays(personId: string, days: SpecialDays): Promise<void> {
    const table = this.db.from("member_special_days");
    if (!days.birthday && !days.anniversary) check(await table.delete().eq("person_id", personId));
    else check(await table.upsert({ person_id: personId, ...specialDaysToColumns(days) }, { onConflict: "person_id" }));
  }

  async listSettings(): Promise<Setting[]> {
    const rows = check(await this.db.from("site_settings").select("key, value, is_public").order("key")) as { key: string; value: unknown; is_public: boolean }[];
    return rows.map((r) => ({ key: r.key, value: r.value, isPublic: r.is_public }));
  }

  async saveSettings(rows: Setting[]): Promise<void> {
    check(
      await this.db.from("site_settings").upsert(
        rows.map((r) => ({ key: r.key, value: r.value, is_public: r.isPublic })),
        { onConflict: "key" },
      ),
    );
  }

  // Club content ------------------------------------------------------------

  /** Insert (id null) or update one row; returns the id. */
  private async write(table: ClubTable, id: string | null, values: Record<string, unknown>): Promise<string> {
    if (id === null) {
      const row = check(await this.db.from(table).insert(values).select("id").single()) as { id: string };
      return row.id;
    }
    const rows = check(await this.db.from(table).update(values).eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
    return id;
  }

  private async remove(table: ClubTable, id: string): Promise<void> {
    const rows = check(await this.db.from(table).delete().eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
  }

  private async one<T>(table: ClubTable, columns: string, id: string): Promise<T | null> {
    return check(await this.db.from(table).select(columns).eq("id", id).maybeSingle()) as T | null;
  }

  /** The next sort_order for a new row: one more than the largest. */
  private async nextOrder(table: "faqs" | "testimonials" | "club_resources"): Promise<number> {
    const rows = check(await this.db.from(table).select("sort_order").order("sort_order", { ascending: false }).limit(1)) as { sort_order: number }[];
    return rows.length > 0 ? rows[0].sort_order + 1 : 0;
  }

  private async reorder(table: "faqs" | "testimonials" | "club_resources", ids: string[]): Promise<void> {
    // One small update per row, in order; the lists are short.
    for (const [i, id] of ids.entries()) {
      const rows = check(await this.db.from(table).update({ sort_order: i }).eq("id", id).select("id")) as { id: string }[];
      if (rows.length === 0) throw new AdminError("not_found");
    }
  }

  async listAwards(): Promise<AdminAward[]> {
    const rows = check(
      await this.db.from("awards").select(AWARD_COLUMNS).order("awarded_on", { ascending: false }).order("title").limit(LIST_LIMIT),
    ) as unknown as AwardRow[];
    return rows.map(toAward);
  }

  async getAward(id: string): Promise<AdminAward | null> {
    const row = await this.one<AwardRow>("awards", AWARD_COLUMNS, id);
    return row ? toAward(row) : null;
  }

  saveAward(id: string | null, a: AwardInput): Promise<string> {
    return this.write("awards", id, {
      person_id: a.personId,
      meeting_id: a.meetingId,
      category: a.category,
      title: a.title,
      awarded_on: a.awardedOn,
      published: a.published,
    });
  }

  deleteAward(id: string): Promise<void> {
    return this.remove("awards", id);
  }

  async listMilestones(): Promise<AdminMilestone[]> {
    const rows = check(
      await this.db.from("milestones").select(MILESTONE_COLUMNS).order("happened_on").order("title").limit(LIST_LIMIT),
    ) as unknown as MilestoneRow[];
    return rows.map(toMilestone);
  }

  async getMilestone(id: string): Promise<AdminMilestone | null> {
    const row = await this.one<MilestoneRow>("milestones", MILESTONE_COLUMNS, id);
    return row ? toMilestone(row) : null;
  }

  saveMilestone(id: string | null, m: MilestoneInput): Promise<string> {
    return this.write("milestones", id, {
      happened_on: m.happenedOn,
      title: m.title,
      body: m.body,
      kind: m.kind,
      meeting_id: m.meetingId,
      published: m.published,
    });
  }

  deleteMilestone(id: string): Promise<void> {
    return this.remove("milestones", id);
  }

  async listFaqs(): Promise<AdminFaq[]> {
    const rows = check(await this.db.from("faqs").select(FAQ_COLUMNS).order("sort_order").order("created_at").limit(LIST_LIMIT)) as FaqRow[];
    return rows.map(toFaq);
  }

  async getFaq(id: string): Promise<AdminFaq | null> {
    const row = await this.one<FaqRow>("faqs", FAQ_COLUMNS, id);
    return row ? toFaq(row) : null;
  }

  async saveFaq(id: string | null, f: FaqInput): Promise<string> {
    const values: Record<string, unknown> = { question: f.question, answer: f.answer, published: f.published };
    if (id === null) values.sort_order = await this.nextOrder("faqs");
    return this.write("faqs", id, values);
  }

  deleteFaq(id: string): Promise<void> {
    return this.remove("faqs", id);
  }

  setFaqOrder(ids: string[]): Promise<void> {
    return this.reorder("faqs", ids);
  }

  async listResources(): Promise<AdminResource[]> {
    const rows = check(await this.db.from("club_resources").select(RESOURCE_COLUMNS).order("sort_order").order("created_at").limit(LIST_LIMIT)) as ResourceRow[];
    return rows.map(toResource);
  }

  async getResource(id: string): Promise<AdminResource | null> {
    const row = await this.one<ResourceRow>("club_resources", RESOURCE_COLUMNS, id);
    return row ? toResource(row) : null;
  }

  async saveResource(id: string | null, r: ResourceInput): Promise<string> {
    const values: Record<string, unknown> = { ...r };
    if (id === null) values.sort_order = await this.nextOrder("club_resources");
    return this.write("club_resources", id, values);
  }

  deleteResource(id: string): Promise<void> {
    return this.remove("club_resources", id);
  }

  setResourceOrder(ids: string[]): Promise<void> {
    return this.reorder("club_resources", ids);
  }

  async listTestimonials(): Promise<AdminTestimonial[]> {
    const rows = check(
      await this.db.from("testimonials").select(TESTIMONIAL_COLUMNS).order("sort_order").order("created_at").limit(LIST_LIMIT),
    ) as unknown as TestimonialRow[];
    return rows.map(toTestimonial);
  }

  async getTestimonial(id: string): Promise<AdminTestimonial | null> {
    const row = await this.one<TestimonialRow>("testimonials", TESTIMONIAL_COLUMNS, id);
    return row ? toTestimonial(row) : null;
  }

  async saveTestimonial(id: string | null, t: TestimonialInput): Promise<string> {
    const values: Record<string, unknown> = { person_id: t.personId, quote: t.quote, byline: t.byline, consent: t.consent, published: t.published };
    if (id === null) values.sort_order = await this.nextOrder("testimonials");
    return this.write("testimonials", id, values);
  }

  deleteTestimonial(id: string): Promise<void> {
    return this.remove("testimonials", id);
  }

  setTestimonialOrder(ids: string[]): Promise<void> {
    return this.reorder("testimonials", ids);
  }

  async listOfficers(): Promise<AdminOfficer[]> {
    const rows = check(
      await this.db
        .from("officer_terms")
        .select(OFFICER_COLUMNS)
        .order("term_label", { ascending: false })
        .order("sort_order")
        .order("role")
        .limit(LIST_LIMIT),
    ) as unknown as OfficerRow[];
    return rows.map(toOfficer);
  }

  async getOfficer(id: string): Promise<AdminOfficer | null> {
    const row = await this.one<OfficerRow>("officer_terms", OFFICER_COLUMNS, id);
    return row ? toOfficer(row) : null;
  }

  saveOfficer(id: string | null, o: OfficerInput): Promise<string> {
    return this.write("officer_terms", id, { person_id: o.personId, role: o.role, term_label: o.termLabel, sort_order: o.sortOrder, note: o.note });
  }

  deleteOfficer(id: string): Promise<void> {
    return this.remove("officer_terms", id);
  }

  // Storage --------------------------------------------------------------------
  // supabase-js storage with the admin's own session; the storage policies
  // (20261202090400_storage.sql) decide. https://supabase.com/docs/reference/javascript/storage-from-upload

  async createUploadUrl(name: string): Promise<UploadTarget> {
    joinPath("private-media", name);
    // Needs the insert policy now; the link then works for 2 hours without a session, and can be
    // used again for this name until then (it never replaces a file: no upsert). 2 hours is the
    // shortest the API offers: createSignedUploadUrl takes no expiry option
    // (node_modules/@supabase/storage-js/src/packages/StorageFileApi.ts). So every upload gets a
    // new random name (src/app/admin/_actions/media.ts), the buckets accept only JPEG, WebP and
    // PDF up to 10 MB (20261202090800_storage_limits.sql), and media-flows.ts checks each file.
    const { data, error } = await this.db.storage.from("private-media").createSignedUploadUrl(name);
    if (error || !data) throw storageError(error);
    return { url: data.signedUrl, name };
  }

  async fileInfo(bucket: MediaBucket, name: string): Promise<StoredFile | null> {
    const { data, error } = await this.db.storage.from(bucket).info(name);
    if (error) {
      const e = storageError(error);
      if (e.code === "not_found") return null;
      throw e;
    }
    const meta = (data?.metadata ?? {}) as { size?: unknown; mimetype?: unknown };
    const size = typeof data?.size === "number" ? data.size : Number(meta.size ?? 0);
    const type = typeof data?.contentType === "string" ? data.contentType : typeof meta.mimetype === "string" ? meta.mimetype : null;
    return { size, contentType: type };
  }

  async readFileStart(bucket: MediaBucket, name: string, bytes: number): Promise<Uint8Array | null> {
    // A short signed link, then only the first bytes (HTTP Range), so a 10 MB PDF is not downloaded to check it.
    const url = await this.signedFileUrl(bucket, name, 60);
    if (!url) return null;
    const res = await fetch(url, { headers: { Range: `bytes=0-${bytes - 1}` }, signal: AbortSignal.timeout(8000) });
    if (res.status === 404 || res.status === 400) return null;
    if (!res.ok) throw new AdminError("unavailable");
    return new Uint8Array(await res.arrayBuffer()).subarray(0, bytes);
  }

  async moveFile(name: string, from: MediaBucket, to: MediaBucket): Promise<void> {
    if (from === to) return;
    // Needs update and select; into public-media only while a consented row points at it.
    const { error } = await this.db.storage.from(from).move(name, name, { destinationBucket: to });
    if (error) throw storageError(error);
  }

  async removeFile(bucket: MediaBucket, name: string): Promise<void> {
    const { error } = await this.db.storage.from(bucket).remove([name]);
    if (error) throw storageError(error);
  }

  async signedFileUrl(bucket: MediaBucket, name: string, seconds: number): Promise<string | null> {
    const { data, error } = await this.db.storage.from(bucket).createSignedUrl(name, Math.min(seconds, MEDIA_LIMITS.previewSeconds));
    if (error) {
      const e = storageError(error);
      if (e.code === "not_found") return null;
      throw e;
    }
    return data?.signedUrl ?? null;
  }

  // Photos -----------------------------------------------------------------------

  async listPhotos(meetingId?: string): Promise<AdminPhoto[]> {
    let query = this.db.from("photos").select(PHOTO_COLUMNS);
    if (meetingId) query = query.eq("meeting_id", meetingId);
    const rows = check(await query.order("sort_order").order("created_at").limit(LIST_LIMIT)) as unknown as PhotoRow[];
    const start = (p: PhotoRow) => p.meetings?.starts_at ?? "";
    return rows.sort((a, b) => (start(b) < start(a) ? -1 : start(b) > start(a) ? 1 : 0)).map(toPhoto);
  }

  async getPhoto(id: string): Promise<AdminPhoto | null> {
    const row = check(await this.db.from("photos").select(PHOTO_COLUMNS).eq("id", id).maybeSingle()) as unknown as PhotoRow | null;
    return row ? toPhoto(row) : null;
  }

  async insertPhoto(input: { meetingId: string; storagePath: string; caption: string | null; altText: string | null; kind?: PhotoKind }): Promise<string> {
    const last = check(
      await this.db.from("photos").select("sort_order").eq("meeting_id", input.meetingId).order("sort_order", { ascending: false }).limit(1),
    ) as { sort_order: number }[];
    const row = check(
      await this.db
        .from("photos")
        .insert({
          meeting_id: input.meetingId,
          storage_path: input.storagePath,
          caption: input.caption,
          alt_text: input.altText,
          kind: input.kind ?? "moment",
          sort_order: last.length > 0 ? last[0].sort_order + 1 : 0,
        })
        .select("id")
        .single(),
    ) as { id: string };
    return row.id;
  }

  async updatePhoto(id: string, patch: PhotoPatch): Promise<void> {
    const rows = check(await this.db.from("photos").update(photoValues(patch)).eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
  }

  async deletePhoto(id: string): Promise<void> {
    const rows = check(await this.db.from("photos").delete().eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
  }

  // Newsletters --------------------------------------------------------------------

  async listNewsletters(): Promise<AdminNewsletter[]> {
    const rows = check(await this.db.from("newsletters").select(NEWSLETTER_COLUMNS).order("issue_number", { ascending: false }).limit(LIST_LIMIT)) as NewsletterRow[];
    return rows.map(toNewsletter);
  }

  async getNewsletter(id: string): Promise<AdminNewsletter | null> {
    const row = check(await this.db.from("newsletters").select(NEWSLETTER_COLUMNS).eq("id", id).maybeSingle()) as NewsletterRow | null;
    return row ? toNewsletter(row) : null;
  }

  async insertNewsletter(input: Omit<AdminNewsletter, "id">): Promise<string> {
    const row = check(await this.db.from("newsletters").insert(newsletterValues(input)).select("id").single()) as { id: string };
    return row.id;
  }

  async updateNewsletter(id: string, patch: NewsletterPatch): Promise<void> {
    const rows = check(await this.db.from("newsletters").update(newsletterValues(patch)).eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
  }

  async deleteNewsletter(id: string): Promise<void> {
    const rows = check(await this.db.from("newsletters").delete().eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
  }

  async listAdmins(): Promise<AdminRow[]> {
    // Admins cannot read auth.users; this admin-only function returns the emails.
    // A database without two-step sign-in returns the first four columns only.
    const rows = check(await this.db.rpc("admin_list_admins")) as {
      user_id: string;
      email: string | null;
      added_at: string;
      added_by_email: string | null;
      second_step?: string | null;
      second_step_confirmed_at?: string | null;
      second_step_set_up_at?: string | null;
    }[];
    return rows.map((r) => ({
      userId: r.user_id,
      email: r.email,
      addedByEmail: r.added_by_email,
      createdAt: iso(r.added_at),
      secondStep: r.second_step === "none" || r.second_step === "waiting" || r.second_step === "confirmed" ? r.second_step : null,
      secondStepConfirmedAt: r.second_step_confirmed_at ? iso(r.second_step_confirmed_at) : null,
      secondStepSetUpAt: r.second_step_set_up_at ? iso(r.second_step_set_up_at) : null,
    }));
  }

  async secondStepState(): Promise<SecondStepState | null> {
    return readSecondStepState(this.db);
  }

  async confirmSecondStep(userId: string): Promise<void> {
    check(await this.db.rpc("admin_confirm_second_step", { p_user_id: userId }));
  }

  async requireSecondStep(): Promise<void> {
    check(await this.db.rpc("admin_require_second_step"));
  }

  async addAdminByEmail(email: string): Promise<void> {
    // The function records added_by = the caller and returns nothing.
    check(await this.db.rpc("admin_add_by_email", { p_email: email }));
  }

  async removeAdmin(userId: string): Promise<void> {
    // PostgREST runs each request in READ COMMITTED, which admin_users_lock requires.
    const rows = check(await this.db.from("admin_users").delete().eq("user_id", userId).select("user_id")) as { user_id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
  }

  /** Summed in the database (admin_visitor_stats), never by pulling rows here. */
  async visitorStats(from: string, to: string): Promise<VisitorStats> {
    checkRange(from, to);
    return visitorStatsFromJson(check(await this.db.rpc("admin_visitor_stats", { p_from: from, p_to: to })));
  }
}
