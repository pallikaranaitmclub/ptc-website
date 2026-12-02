import type { FakeMeetingRow, FakePersonRow, FakeStore } from "@/lib/forms/backend/fake";
import { FAKE_USERS } from "./fake-users";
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
  type AgendaRow,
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
 * The admin data on the fake store, for tests and local runs only (refused in
 * production with the fake backend, see auth-config.ts). It copies what the
 * database does for the signed-in user: a non-admin reads nothing and every
 * write is refused (RLS with is_admin()), unique numbers, the last admin rule,
 * added_by = the acting admin, the guestbook reviewer stamp, and an audit row
 * (column names only) for every change.
 */
export class FakeAdminData implements AdminData {
  constructor(
    private readonly store: FakeStore,
    private readonly userId: string,
    private readonly now: () => Date = () => new Date(),
    private readonly newId: () => string = () => crypto.randomUUID(),
  ) {}

  private get s() {
    return this.store.state;
  }

  private admin(): boolean {
    return this.s.admin_users.some((a) => a.user_id === this.userId);
  }

  /** RLS: reads by a non-admin see no rows. */
  private rows<T>(list: T[]): T[] {
    return this.admin() ? list : [];
  }

  /** RLS: writes by a non-admin are refused (42501). */
  private mustBeAdmin(): void {
    if (!this.admin()) throw new AdminError("not_allowed");
  }

  private audit(table: string, rowId: string, action: "insert" | "update" | "delete", columns: string[]): void {
    this.s.audit_log.push({ actor: this.userId, table_name: table, row_id: rowId, action, changed_columns: columns, at: this.now().toISOString() });
  }

  private save(): void {
    this.store.persist();
  }

  async isAdmin(): Promise<boolean> {
    return this.admin();
  }

  async counts(): Promise<DashboardCounts> {
    return {
      pendingWishes: this.rows(this.s.guestbook_entries).filter((g) => g.status === "pending").length,
      newGuests: this.rows(this.s.guest_registrations).filter((g) => !g.handled).length,
      newMessages: this.rows(this.s.contact_messages).filter((m) => !m.handled).length,
    };
  }

  async listGuestRegistrations(): Promise<GuestRegistration[]> {
    return this.rows(this.s.guest_registrations)
      .map((g) => ({
        id: g.id,
        fullName: g.full_name,
        phone: g.phone,
        email: g.email,
        visitDate: g.visit_date,
        heardFrom: g.heard_from,
        alertStatus: g.alert_status,
        handled: g.handled ?? false,
        createdAt: g.created_at ?? g.consent_at,
      }))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async setGuestHandled(id: string, handled: boolean): Promise<void> {
    this.mustBeAdmin();
    const row = this.s.guest_registrations.find((g) => g.id === id);
    if (!row) throw new AdminError("not_found");
    if ((row.handled ?? false) !== handled) this.audit("guest_registrations", id, "update", ["handled"]);
    row.handled = handled;
    this.save();
  }

  async listRsvps(): Promise<Rsvp[]> {
    return this.rows(this.s.rsvps)
      .map((r) => {
        const m = this.s.meetings.find((x) => x.id === r.meeting_id);
        return {
          id: r.id,
          meetingId: r.meeting_id,
          meetingNumber: m?.number ?? null,
          meetingTitle: m?.title ?? null,
          meetingStartsAt: m?.starts_at ?? null,
          fullName: r.full_name,
          phone: r.phone,
          email: r.email,
          attendeeType: r.attendee_type,
          partySize: r.party_size,
          createdAt: r.created_at,
        };
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async listContactMessages(): Promise<ContactMessage[]> {
    return this.rows(this.s.contact_messages)
      .map((m) => ({
        id: m.id,
        fullName: m.full_name,
        email: m.email,
        phone: m.phone,
        message: m.message,
        alertStatus: m.alert_status,
        handled: m.handled ?? false,
        createdAt: m.created_at ?? m.consent_at,
      }))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async setMessageHandled(id: string, handled: boolean): Promise<void> {
    this.mustBeAdmin();
    const row = this.s.contact_messages.find((m) => m.id === id);
    if (!row) throw new AdminError("not_found");
    if ((row.handled ?? false) !== handled) this.audit("contact_messages", id, "update", ["handled"]);
    row.handled = handled;
    this.save();
  }

  async listWishes(status: GuestbookStatus): Promise<Wish[]> {
    return this.rows(this.s.guestbook_entries)
      .filter((g) => g.status === status)
      .map(toWish)
      .sort((a, b) => (status === "pending" ? Date.parse(a.createdAt) - Date.parse(b.createdAt) : Date.parse(b.createdAt) - Date.parse(a.createdAt)));
  }

  async setWishStatus(id: string, status: GuestbookStatus): Promise<Wish> {
    this.mustBeAdmin();
    const row = this.s.guestbook_entries.find((g) => g.id === id);
    if (!row) throw new AdminError("not_found");
    if (row.status !== status) {
      // as private.guestbook_set_reviewer()
      row.status = status;
      row.reviewed_by = this.userId;
      row.reviewed_at = this.now().toISOString();
      this.audit("guestbook_entries", id, "update", ["status", "reviewed_by", "reviewed_at"]);
      this.save();
    }
    return toWish(row);
  }

  async listMeetings(): Promise<Meeting[]> {
    return this.rows(this.s.meetings).map(toMeeting).sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  }

  async getMeeting(id: string): Promise<Meeting | null> {
    const m = this.rows(this.s.meetings).find((x) => x.id === id);
    return m ? toMeeting(m) : null;
  }

  async saveMeeting(id: string | null, input: MeetingInput): Promise<string> {
    this.mustBeAdmin();
    if (this.s.meetings.some((m) => m.number === input.number && m.id !== id)) throw new AdminError("duplicate", "number");
    if (input.endsAt && input.endsAt < input.startsAt) throw new AdminError("invalid", "ends_at");
    const row: FakeMeetingRow = {
      id: id ?? this.newId(),
      number: input.number,
      title: input.title,
      theme: input.theme,
      starts_at: input.startsAt,
      ends_at: input.endsAt,
      status: input.status,
      kind: input.kind,
      venue_override: input.venueOverride,
      agenda: structuredClone(input.agenda),
      recap: input.recap,
    };
    if (id === null) {
      this.s.meetings.push(row);
      this.audit("meetings", row.id, "insert", Object.keys(row));
    } else {
      const i = this.s.meetings.findIndex((m) => m.id === id);
      if (i < 0) throw new AdminError("not_found");
      this.s.meetings[i] = row;
      this.audit("meetings", row.id, "update", ["number", "title", "theme", "starts_at", "ends_at", "status", "kind", "agenda", "recap", "venue_override"]);
    }
    this.save();
    return row.id;
  }

  async listMeetingGuests(meetingId: string): Promise<MeetingGuest[]> {
    return this.rows(this.s.meeting_guests)
      .filter((g) => g.meeting_id === meetingId)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((g) => ({ personId: g.person_id, roleLabel: g.role_label }));
  }

  async setMeetingGuests(meetingId: string, guests: MeetingGuest[]): Promise<void> {
    this.mustBeAdmin();
    for (const g of guests) {
      if (!this.s.people.some((p) => p.id === g.personId)) throw new AdminError("not_found", "person");
    }
    this.s.meeting_guests = this.s.meeting_guests.filter((g) => g.meeting_id !== meetingId);
    guests.forEach((g, i) => {
      const id = this.newId();
      this.s.meeting_guests.push({ id, meeting_id: meetingId, person_id: g.personId, role_label: g.roleLabel, sort_order: i });
    });
    this.audit("meeting_guests", meetingId, "update", ["person_id", "role_label", "sort_order"]);
    this.save();
  }

  async listPeople(): Promise<Person[]> {
    return this.rows(this.s.people)
      .map(toPerson)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  async getPerson(id: string): Promise<Person | null> {
    const p = this.rows(this.s.people).find((x) => x.id === id);
    return p ? toPerson(p) : null;
  }

  async savePerson(id: string | null, input: PersonInput): Promise<string> {
    this.mustBeAdmin();
    const existing = id === null ? null : this.s.people.find((p) => p.id === id);
    if (id !== null && !existing) throw new AdminError("not_found");
    const photoPath = existing?.photo_path ?? null;
    // people_public_photo_needs_consent and the storage rule (PT409)
    if (photoPath?.startsWith("public-media/") && !(input.consentPhoto && input.consentProfile) && existing?.consent_photo) {
      throw new AdminError("public_file");
    }
    const row: FakePersonRow = {
      id: id ?? this.newId(),
      full_name: input.fullName,
      bio: input.bio,
      photo_path: photoPath,
      phone: input.phone,
      email: input.email,
      consent_profile: input.consentProfile,
      consent_photo: input.consentPhoto,
      consent_phone: input.consentPhone,
      consent_email: input.consentEmail,
      kind: input.kind,
    };
    if (existing) Object.assign(existing, row);
    else this.s.people.push(row);
    this.audit("people", row.id, existing ? "update" : "insert", Object.keys(row));
    this.save();
    return row.id;
  }

  async listSettings(): Promise<Setting[]> {
    return this.rows(this.s.site_settings).map((r) => ({ key: r.key, value: structuredClone(r.value), isPublic: r.is_public }));
  }

  async saveSettings(rows: Setting[]): Promise<void> {
    this.mustBeAdmin();
    for (const r of rows) {
      if (!/^[a-z0-9_.-]{1,64}$/.test(r.key)) throw new AdminError("invalid", "key");
      const existing = this.s.site_settings.find((x) => x.key === r.key);
      if (existing) {
        const changed = JSON.stringify(existing.value) !== JSON.stringify(r.value) || existing.is_public !== r.isPublic;
        existing.value = structuredClone(r.value);
        existing.is_public = r.isPublic;
        if (changed) this.audit("site_settings", r.key, "update", ["value", "is_public"]);
      } else {
        this.s.site_settings.push({ key: r.key, value: structuredClone(r.value), is_public: r.isPublic });
        this.audit("site_settings", r.key, "insert", ["key", "value", "is_public"]);
      }
    }
    this.save();
  }

  // Club content: awards, milestones, FAQs, testimonials, officers -----------------

  private personName(id: string): string | null {
    return this.s.people.find((p) => p.id === id)?.full_name ?? null;
  }

  private meetingNumber(id: string | null): number | null {
    return id === null ? null : (this.s.meetings.find((m) => m.id === id)?.number ?? null);
  }

  /** Foreign keys: a missing person or meeting is refused (23503). */
  private mustExist(personId: string | null, meetingId: string | null): void {
    if (personId !== null && !this.s.people.some((p) => p.id === personId)) throw new AdminError("not_found", "reference");
    if (meetingId !== null && !this.s.meetings.some((m) => m.id === meetingId)) throw new AdminError("not_found", "reference");
  }

  /** Insert or replace a row in one of the club tables, with an audit row. */
  private upsert<T extends { id: string }>(table: "awards" | "milestones" | "faqs" | "testimonials" | "officer_terms", id: string | null, row: Omit<T, "id">): string {
    const list = this.s[table] as unknown as T[];
    const full = { ...row, id: id ?? this.newId() } as T;
    if (id === null) {
      list.push(full);
      this.audit(table, full.id, "insert", Object.keys(full));
    } else {
      const i = list.findIndex((r) => r.id === id);
      if (i < 0) throw new AdminError("not_found");
      list[i] = { ...list[i], ...full };
      this.audit(table, id, "update", Object.keys(row));
    }
    this.save();
    return full.id;
  }

  private remove(table: "awards" | "milestones" | "faqs" | "testimonials" | "officer_terms", id: string): void {
    this.mustBeAdmin();
    const list = this.s[table] as unknown as { id: string }[];
    const i = list.findIndex((r) => r.id === id);
    if (i < 0) throw new AdminError("not_found");
    list.splice(i, 1);
    this.audit(table, id, "delete", []);
    this.save();
  }

  private reorder(table: "faqs" | "testimonials", ids: string[]): void {
    this.mustBeAdmin();
    const list = this.s[table] as { id: string; sort_order: number }[];
    ids.forEach((id, i) => {
      const row = list.find((r) => r.id === id);
      if (!row) throw new AdminError("not_found");
      if (row.sort_order !== i) this.audit(table, id, "update", ["sort_order"]);
      row.sort_order = i;
    });
    this.save();
  }

  private toAward(a: FakeStore["state"]["awards"][number]): AdminAward {
    return {
      id: a.id,
      personId: a.person_id,
      personName: this.personName(a.person_id),
      meetingId: a.meeting_id,
      meetingNumber: this.meetingNumber(a.meeting_id),
      category: a.category,
      title: a.title,
      awardedOn: a.awarded_on,
      published: a.published,
    };
  }

  async listAwards(): Promise<AdminAward[]> {
    return this.rows(this.s.awards)
      .map((a) => this.toAward(a))
      .sort((a, b) => b.awardedOn.localeCompare(a.awardedOn) || a.title.localeCompare(b.title));
  }

  async getAward(id: string): Promise<AdminAward | null> {
    const a = this.rows(this.s.awards).find((x) => x.id === id);
    return a ? this.toAward(a) : null;
  }

  async saveAward(id: string | null, input: AwardInput): Promise<string> {
    this.mustBeAdmin();
    this.mustExist(input.personId, input.meetingId);
    return this.upsert("awards", id, {
      person_id: input.personId,
      meeting_id: input.meetingId,
      category: input.category,
      title: input.title,
      awarded_on: input.awardedOn,
      published: input.published,
    });
  }

  async deleteAward(id: string): Promise<void> {
    this.remove("awards", id);
  }

  private toMilestone(m: FakeStore["state"]["milestones"][number]): AdminMilestone {
    return {
      id: m.id,
      happenedOn: m.happened_on,
      title: m.title,
      body: m.body,
      kind: m.kind,
      meetingId: m.meeting_id,
      meetingNumber: this.meetingNumber(m.meeting_id),
      published: m.published,
    };
  }

  async listMilestones(): Promise<AdminMilestone[]> {
    return this.rows(this.s.milestones)
      .map((m) => this.toMilestone(m))
      .sort((a, b) => a.happenedOn.localeCompare(b.happenedOn) || a.title.localeCompare(b.title));
  }

  async getMilestone(id: string): Promise<AdminMilestone | null> {
    const m = this.rows(this.s.milestones).find((x) => x.id === id);
    return m ? this.toMilestone(m) : null;
  }

  async saveMilestone(id: string | null, input: MilestoneInput): Promise<string> {
    this.mustBeAdmin();
    this.mustExist(null, input.meetingId);
    const existing = id === null ? null : this.s.milestones.find((m) => m.id === id);
    return this.upsert("milestones", id, {
      happened_on: input.happenedOn,
      title: input.title,
      body: input.body,
      kind: input.kind,
      meeting_id: input.meetingId,
      photo_id: existing?.photo_id ?? null,
      published: input.published,
    });
  }

  async deleteMilestone(id: string): Promise<void> {
    this.remove("milestones", id);
  }

  async listFaqs(): Promise<AdminFaq[]> {
    return this.rows(this.s.faqs)
      .map((f) => ({ id: f.id, question: f.question, answer: f.answer, sortOrder: f.sort_order, published: f.published }))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async getFaq(id: string): Promise<AdminFaq | null> {
    return (await this.listFaqs()).find((f) => f.id === id) ?? null;
  }

  private nextOrder(list: { sort_order: number }[]): number {
    return list.reduce((max, r) => Math.max(max, r.sort_order + 1), 0);
  }

  async saveFaq(id: string | null, input: FaqInput): Promise<string> {
    this.mustBeAdmin();
    const existing = id === null ? null : this.s.faqs.find((f) => f.id === id);
    return this.upsert("faqs", id, {
      question: input.question,
      answer: input.answer,
      published: input.published,
      sort_order: existing?.sort_order ?? this.nextOrder(this.s.faqs),
    });
  }

  async deleteFaq(id: string): Promise<void> {
    this.remove("faqs", id);
  }

  async setFaqOrder(ids: string[]): Promise<void> {
    this.reorder("faqs", ids);
  }

  private toTestimonial(t: FakeStore["state"]["testimonials"][number]): AdminTestimonial {
    return {
      id: t.id,
      personId: t.person_id,
      personName: this.personName(t.person_id),
      quote: t.quote,
      consent: t.consent,
      published: t.published,
      sortOrder: t.sort_order,
    };
  }

  async listTestimonials(): Promise<AdminTestimonial[]> {
    return this.rows(this.s.testimonials)
      .map((t) => this.toTestimonial(t))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async getTestimonial(id: string): Promise<AdminTestimonial | null> {
    const t = this.rows(this.s.testimonials).find((x) => x.id === id);
    return t ? this.toTestimonial(t) : null;
  }

  async saveTestimonial(id: string | null, input: TestimonialInput): Promise<string> {
    this.mustBeAdmin();
    this.mustExist(input.personId, null);
    const existing = id === null ? null : this.s.testimonials.find((t) => t.id === id);
    return this.upsert("testimonials", id, {
      person_id: input.personId,
      quote: input.quote,
      consent: input.consent,
      published: input.published,
      sort_order: existing?.sort_order ?? this.nextOrder(this.s.testimonials),
    });
  }

  async deleteTestimonial(id: string): Promise<void> {
    this.remove("testimonials", id);
  }

  async setTestimonialOrder(ids: string[]): Promise<void> {
    this.reorder("testimonials", ids);
  }

  private toOfficer(o: FakeStore["state"]["officer_terms"][number]): AdminOfficer {
    return { id: o.id, personId: o.person_id, personName: this.personName(o.person_id), role: o.role, termLabel: o.term_label, sortOrder: o.sort_order };
  }

  async listOfficers(): Promise<AdminOfficer[]> {
    return this.rows(this.s.officer_terms)
      .map((o) => this.toOfficer(o))
      .sort((a, b) => b.termLabel.localeCompare(a.termLabel) || a.sortOrder - b.sortOrder || a.role.localeCompare(b.role));
  }

  async getOfficer(id: string): Promise<AdminOfficer | null> {
    const o = this.rows(this.s.officer_terms).find((x) => x.id === id);
    return o ? this.toOfficer(o) : null;
  }

  async saveOfficer(id: string | null, input: OfficerInput): Promise<string> {
    this.mustBeAdmin();
    this.mustExist(input.personId, null);
    if (!/^[0-9]{4}-[0-9]{2}$/.test(input.termLabel)) throw new AdminError("invalid", "term_label");
    const existing = id === null ? null : this.s.officer_terms.find((o) => o.id === id);
    return this.upsert("officer_terms", id, {
      person_id: input.personId,
      role: input.role,
      term_label: input.termLabel,
      starts_on: existing?.starts_on ?? null,
      ends_on: existing?.ends_on ?? null,
      sort_order: input.sortOrder,
    });
  }

  async deleteOfficer(id: string): Promise<void> {
    this.remove("officer_terms", id);
  }

  private emailOf(userId: string | null): string | null {
    return FAKE_USERS.find((u) => u.id === userId)?.email ?? null;
  }

  /** public.admin_list_admins(): refuses a non-admin (42501), like the function. */
  async listAdmins(): Promise<AdminRow[]> {
    this.mustBeAdmin();
    return [...this.s.admin_users]
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.user_id.localeCompare(b.user_id))
      .map((a) => ({ userId: a.user_id, email: this.emailOf(a.user_id), addedByEmail: this.emailOf(a.added_by), createdAt: a.created_at }));
  }

  /** public.admin_add_by_email(): a confirmed login only; already an admin is a no-op. */
  async addAdminByEmail(email: string): Promise<void> {
    this.mustBeAdmin();
    const wanted = email.trim().toLowerCase();
    const user = FAKE_USERS.find((u) => u.emailConfirmed && u.email.toLowerCase() === wanted);
    if (!wanted || !user) throw new AdminError("not_found", "no_confirmed_user");
    if (this.s.admin_users.some((a) => a.user_id === user.id)) return;
    this.s.admin_users.push({ user_id: user.id, added_by: this.userId, created_at: this.now().toISOString() });
    this.audit("admin_users", user.id, "insert", ["user_id", "added_by"]);
    this.save();
  }

  async removeAdmin(userId: string): Promise<void> {
    this.mustBeAdmin();
    const rest = this.s.admin_users.filter((a) => a.user_id !== userId);
    if (rest.length === this.s.admin_users.length) throw new AdminError("not_found");
    // private.admin_users_keep_one()
    if (rest.length === 0) throw new AdminError("last_admin");
    this.s.admin_users = rest;
    this.audit("admin_users", userId, "delete", ["user_id", "added_by"]);
    this.save();
  }
}

function toWish(g: FakeStore["state"]["guestbook_entries"][number]): Wish {
  return {
    id: g.id,
    displayName: g.display_name,
    message: g.message,
    relation: g.relation,
    status: g.status,
    createdAt: g.created_at,
    reviewedAt: g.reviewed_at ?? null,
  };
}

export function agendaFromJson(value: unknown): AgendaRow[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((r) => {
    if (typeof r !== "object" || r === null) return [];
    const o = r as Record<string, unknown>;
    const s = (v: unknown) => (typeof v === "string" ? v : "");
    return [{ time: s(o.time), item: s(o.item), who: s(o.who) }];
  });
}

function toMeeting(m: FakeMeetingRow): Meeting {
  return {
    id: m.id,
    number: m.number,
    title: m.title,
    theme: m.theme,
    startsAt: m.starts_at,
    endsAt: m.ends_at,
    status: m.status,
    kind: m.kind,
    agenda: agendaFromJson(m.agenda),
    recap: m.recap ?? null,
    venueOverride: m.venue_override,
  };
}

function toPerson(p: FakePersonRow): Person {
  return {
    id: p.id,
    fullName: p.full_name,
    kind: p.kind ?? "member",
    bio: p.bio,
    phone: p.phone,
    email: p.email,
    photoPath: p.photo_path,
    consentProfile: p.consent_profile,
    consentPhoto: p.consent_photo,
    consentPhone: p.consent_phone,
    consentEmail: p.consent_email,
  };
}
