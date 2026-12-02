import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { agendaFromJson } from "./fake-data";
import {
  AdminError,
  type AdminAward,
  type AdminFaq,
  type AdminMilestone,
  type AdminOfficer,
  type AdminTestimonial,
  type AwardInput,
  type FaqInput,
  type MilestoneInput,
  type OfficerInput,
  type TestimonialInput,
  type AdminData,
  type AdminRow,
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
  type Wish,
} from "./types";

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

/** Postgres and PostgREST errors as AdminError, for plain-words messages. */
export function toAdminError(error: PgError): AdminError {
  const code = error?.code ?? "";
  const message = error?.message ?? "";
  if (!code && /^(TimeoutError|AbortError|TypeError)\b/.test(message)) return new AdminError("unavailable");
  if (code === "42501" || code === "PGRST301" || code === "PGRST302") return new AdminError("not_allowed");
  if (code === "23505") return new AdminError("duplicate", /number/.test(`${message} ${error?.details ?? ""}`) ? "number" : null);
  if (code === "23503") return new AdminError("not_found", "reference");
  if (code === "PT409") return new AdminError("public_file");
  if (code === "PT404" && message === "no_confirmed_user") return new AdminError("not_found", "no_confirmed_user");
  if (code === "P0001" && message === "last_admin") return new AdminError("last_admin");
  if (code === "23514" && /people_public_photo_needs_consent/.test(message)) return new AdminError("public_file");
  if (code === "23514" || code === "23502" || code === "22001" || code === "22P02" || code === "22007" || code === "22008") {
    return new AdminError("invalid");
  }
  if (code === "PGRST116") return new AdminError("not_found");
  return new AdminError("unexpected", code || null);
}

function check<T>(result: { data: T; error: PgError }): T {
  if (result.error) throw toAdminError(result.error);
  return result.data;
}

const LIST_LIMIT = 500;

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
};

const iso = (v: string) => new Date(Date.parse(v)).toISOString();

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
  consent: boolean;
  published: boolean;
  sort_order: number;
  people: { full_name: string } | null;
};

type OfficerRow = { id: string; person_id: string; role: string; term_label: string; sort_order: number; people: { full_name: string } | null };

const AWARD_COLUMNS = "id, person_id, meeting_id, category, title, awarded_on, published, people(full_name), meetings(number)";
const MILESTONE_COLUMNS = "id, happened_on, title, body, kind, meeting_id, published, meetings(number)";
const FAQ_COLUMNS = "id, question, answer, sort_order, published";
const TESTIMONIAL_COLUMNS = "id, person_id, quote, consent, published, sort_order, people(full_name)";
const OFFICER_COLUMNS = "id, person_id, role, term_label, sort_order, people(full_name)";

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

const toTestimonial = (t: TestimonialRow): AdminTestimonial => ({
  id: t.id,
  personId: t.person_id,
  personName: t.people?.full_name ?? null,
  quote: t.quote,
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
});

type ClubTable = "awards" | "milestones" | "faqs" | "testimonials" | "officer_terms";

const MEETING_COLUMNS = "id, number, title, theme, starts_at, ends_at, status, kind, agenda, recap, venue_override";
const PERSON_COLUMNS = "id, full_name, kind, bio, phone, email, photo_path, consent_profile, consent_photo, consent_phone, consent_email";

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
    const rows = check(
      await this.db
        .from("guest_registrations")
        .select("id, full_name, phone, email, visit_date, heard_from, alert_status, handled, created_at")
        .order("created_at", { ascending: false })
        .limit(LIST_LIMIT),
    ) as GuestRow[];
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
    }));
  }

  private async setHandled(table: string, id: string, handled: boolean): Promise<void> {
    const rows = check(await this.db.from(table).update({ handled }).eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
  }

  setGuestHandled(id: string, handled: boolean): Promise<void> {
    return this.setHandled("guest_registrations", id, handled);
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
      await this.db.from("meeting_guests").select("person_id, role_label, sort_order").eq("meeting_id", meetingId).order("sort_order"),
    ) as { person_id: string; role_label: string }[];
    return rows.map((r) => ({ personId: r.person_id, roleLabel: r.role_label }));
  }

  async setMeetingGuests(meetingId: string, guests: MeetingGuest[]): Promise<void> {
    // Keep rows that stay (upsert on the unique pair), then remove the rest.
    if (guests.length > 0) {
      check(
        await this.db.from("meeting_guests").upsert(
          guests.map((g, i) => ({ meeting_id: meetingId, person_id: g.personId, role_label: g.roleLabel, sort_order: i })),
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
    };
    if (id === null) {
      const row = check(await this.db.from("people").insert(values).select("id").single()) as { id: string };
      return row.id;
    }
    const rows = check(await this.db.from("people").update(values).eq("id", id).select("id")) as { id: string }[];
    if (rows.length === 0) throw new AdminError("not_found");
    return id;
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
  private async nextOrder(table: "faqs" | "testimonials"): Promise<number> {
    const rows = check(await this.db.from(table).select("sort_order").order("sort_order", { ascending: false }).limit(1)) as { sort_order: number }[];
    return rows.length > 0 ? rows[0].sort_order + 1 : 0;
  }

  private async reorder(table: "faqs" | "testimonials", ids: string[]): Promise<void> {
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
    const values: Record<string, unknown> = { person_id: t.personId, quote: t.quote, consent: t.consent, published: t.published };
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
    return this.write("officer_terms", id, { person_id: o.personId, role: o.role, term_label: o.termLabel, sort_order: o.sortOrder });
  }

  deleteOfficer(id: string): Promise<void> {
    return this.remove("officer_terms", id);
  }

  async listAdmins(): Promise<AdminRow[]> {
    // Admins cannot read auth.users; this admin-only function returns the emails.
    const rows = check(await this.db.rpc("admin_list_admins")) as {
      user_id: string;
      email: string | null;
      added_at: string;
      added_by_email: string | null;
    }[];
    return rows.map((r) => ({ userId: r.user_id, email: r.email, addedByEmail: r.added_by_email, createdAt: iso(r.added_at) }));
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
}
