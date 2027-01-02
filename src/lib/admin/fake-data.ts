import type { FakeMeetingRow, FakeNewsletterRow, FakePersonRow, FakePhotoRow, FakeState, FakeStore } from "@/lib/forms/backend/fake";
import { evaluatorSlots, parseAgendaPlan, speakerSlots, type AgendaPlan } from "@/lib/roles/agenda";
import { cleanRoleText } from "@/lib/roles/roles";
import { EMPTY_DETAILS, slotNameKey, type RoleDetails } from "@/lib/roles/site-booking";
import { holderColumns, newSlotNames } from "./role-slots";
import { PHOTO_KINDS } from "@/lib/forms/backend/types";
import { MEDIA_LIMITS } from "@/lib/media/files";
import { fakeSignedReadUrl, fakeUploadUrl, findObject, publicFileAllowed, publicFileExists } from "@/lib/media/fake-storage";
import { isStoredPath, joinPath } from "@/lib/media/paths";
import { ANY_APP, fakeConfirmSecondStep, fakeForgetCheckedSessions, fakeIsAdmin, fakeRequireSecondStep, fakeSecondStepConfirmed, fakeSecondStepOf, fakeSecondStepState, type FakeStep } from "./fake-second-step";
import { FAKE_USERS } from "./fake-users";
import { computeVisitorStats } from "./visitors";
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
  type AdminMeetingRole,
  type AdminRoleSlot,
  type RoleBooking,
  type SlotHolder,
  type T360Meeting,
  type T360SyncSummary,
  type VisitorStats,
  type Wish,
  type WeeklyStatus,
} from "./types";
import { specialDaysFromColumns, type SpecialDays } from "@/lib/special-days/dates";
import { fakeSaveSpecialDays } from "@/lib/special-days/fake-store";
import type { AdminResource, ResourceInput } from "@/lib/resources/resources";
import { countLog } from "@/lib/weekly/store";
import { GUEST_MESSAGES, type GuestStage } from "@/lib/guests/planner";

/** RoleDetails key to its meeting_role_slots column. */
const SLOT_DETAIL_COLUMN = {
  speechTitle: "speech_title",
  pathwaysPath: "pathways_path",
  pathwaysLevel: "pathways_level",
  project: "project",
  minutesMin: "minutes_min",
  minutesMax: "minutes_max",
  word: "word",
  idiom: "idiom",
  quote: "quote",
  theme: "theme",
} as const satisfies Record<keyof RoleDetails, string>;
// meeting_role_slots text checks: no control characters, no bidi or zero-width format characters
const SLOT_TEXT_CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;

/** The role board tables in the fake store (row types in fake.ts), for seed files. */
export type RoleBoardFakeTables = Pick<FakeState, "t360_meetings" | "meeting_roles" | "t360_sync_runs">;
/** A person row with people.t360_name (missing in older fake stores means null). */
type FakePersonWithT360 = FakePersonRow & { t360_name?: string | null };

/** As the unique index on people: lower, trimmed, inner whitespace collapsed. */
const t360Key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
// people_t360_name checks: at most 100 characters, no control characters, no bidi or zero-width format characters
const T360_NAME_CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;

/**
 * The admin data on the fake store, for tests and local runs only (refused in
 * production with the fake backend, see auth-config.ts). It copies what the
 * database does for the signed-in user: a non-admin reads nothing and every
 * write is refused (RLS with is_admin()), unique numbers, the last admin rule,
 * added_by = the acting admin, the guestbook reviewer stamp, and an audit row
 * (column names only) for every change. secondStep says whether this
 * session passed the authenticator app code (the token's aal2 with amr totp)
 * and whether the website checked that code for it: is_admin() asks for both
 * once an app is recorded (fake-second-step.ts). `true` is short for both.
 */
export class FakeAdminData implements AdminData {
  constructor(
    private readonly store: FakeStore,
    private readonly userId: string,
    private readonly now: () => Date = () => new Date(),
    private readonly newId: () => string = () => crypto.randomUUID(),
    secondStep: FakeStep | boolean = false,
  ) {
    this.secondStep = typeof secondStep === "boolean" ? { passed: secondStep, checkedWith: secondStep ? ANY_APP : null } : secondStep;
  }

  private readonly secondStep: FakeStep;

  private get s() {
    return this.store.state;
  }

  /** public.is_admin() */
  private admin(): boolean {
    return fakeIsAdmin(this.s, this.userId, this.secondStep);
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
  // Meeting feedback and voting: admins read and delete slips and ratings (RLS), deletes audited.

  async ratingSummary(): Promise<RatingSummary[]> {
    this.mustBeAdmin();
    return this.s.meetings
      .flatMap((m) => {
        const rows = this.s.meeting_ratings.filter((r) => r.meeting_id === m.id);
        if (rows.length === 0) return [];
        const member = rows.filter((r) => r.is_member).length;
        return [{
          meetingId: m.id,
          meetingNumber: m.number,
          meetingTitle: m.title,
          startsAt: new Date(m.starts_at).toISOString(),
          ratings: rows.length,
          averageStars: Math.round((rows.reduce((t, r) => t + r.stars, 0) / rows.length) * 100) / 100,
          memberRatings: member,
          guestRatings: rows.length - member,
        }];
      })
      .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  }

  async listFeedback(meetingId: string | null): Promise<{ ratings: AdminRating[]; slips: AdminSlip[] }> {
    const mine = <T extends { meeting_id: string; created_at: string }>(list: T[]) =>
      this.rows(list).filter((r) => meetingId === null || r.meeting_id === meetingId).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    const number = (id: string) => this.s.meetings.find((m) => m.id === id)?.number ?? null;
    return {
      ratings: mine(this.s.meeting_ratings).map((r) => ({
        id: r.id, meetingId: r.meeting_id, meetingNumber: number(r.meeting_id), stars: r.stars, enjoyed: r.enjoyed, improve: r.improve,
        comeAgain: r.come_again, name: r.name, isMember: r.is_member, createdAt: r.created_at,
      })),
      slips: mine(this.s.feedback_slips).map((x) => ({
        id: x.id, meetingId: x.meeting_id, meetingNumber: number(x.meeting_id), speakerName: this.s.people.find((p) => p.id === x.speaker_person_id)?.full_name ?? null,
        wentWell: x.went_well, tryNext: x.try_next, writerName: x.writer_name, createdAt: x.created_at,
      })),
    };
  }

  private removeFeedback(table: "feedback_slips" | "meeting_ratings", id: string): void {
    this.mustBeAdmin();
    const list = this.s[table] as { id: string }[];
    const i = list.findIndex((r) => r.id === id);
    if (i < 0) throw new AdminError("not_found");
    list.splice(i, 1);
    if (table === "meeting_ratings") this.s.meeting_rating_authors = this.s.meeting_rating_authors.filter((a) => a.rating_id !== id);
    this.audit(table, id, "delete", []);
    this.save();
  }

  async deleteFeedbackSlip(id: string): Promise<void> {
    this.removeFeedback("feedback_slips", id);
  }

  async deleteMeetingRating(id: string): Promise<void> {
    this.removeFeedback("meeting_ratings", id);
  }

  async meetingRoomCodes(): Promise<MeetingRoomCode[]> {
    return this.rows(this.s.meeting_rooms).flatMap((r) => {
      const m = this.s.meetings.find((x) => x.id === r.meeting_id && x.status === "published");
      return m ? [{ meetingId: m.id, number: m.number, startsAt: new Date(m.starts_at).toISOString(), code: r.code }] : [];
    });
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
        invitedBy: g.invited_by ? { id: g.invited_by, name: this.s.people.find((p) => p.id === g.invited_by)?.full_name ?? "A member" } : null,
        stage: g.stage ?? ("registered" as const),
        cameOn: g.came_on ?? null,
        cameAgainOn: g.came_again_on ?? null,
        joinedOn: g.joined_on ?? null,
        emailOptIn: !!g.email_opt_in_at,
        emailsStopped: !!g.emails_stopped_at,
        emailsSent: GUEST_MESSAGES.filter((m) => this.s.guest_email_log.some((l) => l.registration_id === g.id && l.message === m && l.status === "sent")),
      }))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async setGuestStage(id: string, stage: GuestStage, date: string): Promise<void> {
    this.mustBeAdmin();
    const row = this.s.guest_registrations.find((g) => g.id === id);
    if (!row) throw new AdminError("not_found");
    const column = ({ registered: null, came: "came_on", came_again: "came_again_on", joined: "joined_on" } as const)[stage];
    const changed = [...((row.stage ?? "registered") !== stage ? ["stage"] : []), ...(column && row[column] !== date ? [column] : [])];
    row.stage = stage;
    if (column) row[column] = date;
    if (changed.length > 0) this.audit("guest_registrations", id, "update", changed);
    this.save();
  }

  async setGuestHandled(id: string, handled: boolean): Promise<void> {
    this.mustBeAdmin();
    const row = this.s.guest_registrations.find((g) => g.id === id);
    if (!row) throw new AdminError("not_found");
    if ((row.handled ?? false) !== handled) this.audit("guest_registrations", id, "update", ["handled"]);
    row.handled = handled;
    this.save();
  }

  async deleteGuest(id: string): Promise<void> {
    this.mustBeAdmin();
    const i = this.s.guest_registrations.findIndex((g) => g.id === id);
    if (i < 0) throw new AdminError("not_found");
    this.s.guest_registrations.splice(i, 1);
    this.audit("guest_registrations", id, "delete", []);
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
    // role_booking is changed only by setRoleBooking, agenda_plan only by saveAgendaPlan
    const before = id === null ? undefined : this.s.meetings.find((m) => m.id === id);
    if (before?.role_booking) row.role_booking = before.role_booking;
    if (before?.agenda_plan !== undefined) row.agenda_plan = before.agenda_plan;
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
      .map((g) => ({ personId: g.person_id, roleLabel: g.role_label, message: g.message ?? null }));
  }

  async setMeetingGuests(meetingId: string, guests: MeetingGuest[]): Promise<void> {
    this.mustBeAdmin();
    for (const g of guests) {
      if (!this.s.people.some((p) => p.id === g.personId)) throw new AdminError("not_found", "person");
      // meeting_guests_message_length
      if (g.message !== null && [...g.message].length > 1000) throw new AdminError("invalid", "message");
    }
    this.s.meeting_guests = this.s.meeting_guests.filter((g) => g.meeting_id !== meetingId);
    guests.forEach((g, i) => {
      const id = this.newId();
      this.s.meeting_guests.push({ id, meeting_id: meetingId, person_id: g.personId, role_label: g.roleLabel, sort_order: i, message: g.message });
    });
    this.audit("meeting_guests", meetingId, "update", ["person_id", "role_label", "sort_order", "message"]);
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
    const photoPath = input.photoPath === undefined ? (existing?.photo_path ?? null) : input.photoPath;
    // private.guard_public_file('photo_path', 'consent_profile', 'consent_photo') runs before the checks (PT409):
    // while the public file exists the path may not change and neither consent may go off
    if (existing) {
      const lost =
        photoPath !== existing.photo_path || (existing.consent_profile && !input.consentProfile) || (existing.consent_photo && !input.consentPhoto);
      if (lost && publicFileExists(this.s, existing.photo_path)) throw new AdminError("public_file");
    }
    // people checks: a name of 1 to 100 characters (trimmed), a valid storage path
    if ([...input.fullName.trim()].length < 1 || [...input.fullName.trim()].length > 100) throw new AdminError("invalid", "full_name");
    if (photoPath !== null && !isStoredPath(photoPath)) throw new AdminError("invalid", "photo_path");
    const t360Name = input.t360Name === undefined ? ((existing as FakePersonWithT360 | null)?.t360_name ?? null) : input.t360Name;
    if (t360Name !== null) {
      if ([...t360Name].length > 100 || T360_NAME_CONTROL.test(t360Name)) throw new AdminError("invalid", "t360_name");
      const key = t360Key(t360Name);
      if (this.s.people.some((p: FakePersonWithT360) => p.id !== id && p.t360_name != null && t360Key(p.t360_name) === key)) {
        throw new AdminError("duplicate", "t360_name");
      }
    }
    // people_public_photo_needs_consent (the real error maps to public_file too: toAdminError)
    if (photoPath?.startsWith("public-media/") && !input.consentPhoto) throw new AdminError("public_file");
    const row: FakePersonWithT360 = {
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
      t360_name: t360Name,
    };
    if (existing) Object.assign(existing, row);
    else this.s.people.push(row);
    this.audit("people", row.id, existing ? "update" : "insert", Object.keys(row));
    this.save();
    return row.id;
  }

  async listT360Meetings(): Promise<T360Meeting[]> {
    return this.rows(this.s.t360_meetings)
      .map((m) => ({
        t360MeetingId: m.t360_meeting_id,
        meetingDate: m.meeting_date,
        number: m.t360_number,
        startTime: m.start_time,
        endTime: m.end_time,
        agendaUrl: m.agenda_url,
      }))
      .sort((a, b) => a.meetingDate.localeCompare(b.meetingDate));
  }

  async listMeetingRoles(t360MeetingIds: readonly string[]): Promise<AdminMeetingRole[]> {
    return this.rows(this.s.meeting_roles)
      .filter((r) => t360MeetingIds.includes(r.t360_meeting_id))
      .map((r) => ({
        id: r.id,
        t360RoleId: r.t360_role_id,
        t360MeetingId: r.t360_meeting_id,
        roleName: r.role_name,
        classification: r.classification,
        status: r.status,
        t360Name: r.t360_name,
        personId: r.person_id,
        personName: r.person_id === null ? null : this.personName(r.person_id),
      }));
  }

  async roleSlots(meetingId: string): Promise<{ roleBooking: RoleBooking; slots: AdminRoleSlot[] }> {
    const meeting = this.rows(this.s.meetings).find((m) => m.id === meetingId);
    const slots = this.rows(this.s.meeting_role_slots)
      .filter((r) => r.meeting_id === meetingId)
      .map((r) => ({
        id: r.id,
        meetingId: r.meeting_id,
        roleName: r.role_name,
        personId: r.person_id,
        personName: r.person_id === null ? null : this.personName(r.person_id),
        guestName: r.guest_name,
        details: Object.fromEntries(Object.entries(EMPTY_DETAILS).map(([k]) => [k, r[SLOT_DETAIL_COLUMN[k as keyof RoleDetails]] ?? null])) as RoleDetails,
      }));
    return { roleBooking: meeting?.role_booking ?? "t360", slots };
  }

  async addRoleSlots(meetingId: string, names: string[]): Promise<void> {
    this.mustBeAdmin();
    if (!this.s.meetings.some((m) => m.id === meetingId)) throw new AdminError("not_found", "reference");
    const existing = this.s.meeting_role_slots.filter((r) => r.meeting_id === meetingId).map((r) => r.role_name);
    for (const role_name of newSlotNames(existing, names)) {
      if ([...role_name].length > 80) throw new AdminError("invalid");
      const row = { id: this.newId(), meeting_id: meetingId, role_name, person_id: null, guest_name: null };
      this.s.meeting_role_slots.push(row);
      this.audit("meeting_role_slots", row.id, "insert", ["id", "meeting_id", "role_name"]);
    }
    this.save();
  }

  private slot(id: string) {
    this.mustBeAdmin();
    const row = this.s.meeting_role_slots.find((r) => r.id === id);
    if (!row) throw new AdminError("not_found");
    return row;
  }

  async renameRoleSlot(id: string, name: string): Promise<void> {
    const row = this.slot(id);
    const role_name = cleanRoleText(name);
    if (role_name === "" || [...role_name].length > 80 || SLOT_TEXT_CONTROL.test(name.replace(/\s/g, " "))) throw new AdminError("invalid");
    if (this.s.meeting_role_slots.some((r) => r.meeting_id === row.meeting_id && r.id !== id && slotNameKey(r.role_name) === slotNameKey(role_name))) {
      throw new AdminError("duplicate", "role_name");
    }
    if (row.role_name === role_name) return;
    row.role_name = role_name;
    this.audit("meeting_role_slots", id, "update", ["role_name"]);
    this.save();
  }

  async removeRoleSlot(id: string): Promise<void> {
    const row = this.slot(id);
    if (row.person_id !== null || row.guest_name !== null) throw new AdminError("invalid", "slot_booked");
    this.s.meeting_role_slots = this.s.meeting_role_slots.filter((r) => r.id !== id);
    this.audit("meeting_role_slots", id, "delete", ["id", "meeting_id", "role_name"]);
    this.save();
  }

  async assignRoleSlot(id: string, holder: SlotHolder): Promise<void> {
    const row = this.slot(id);
    const next = holderColumns(holder);
    if (next.guest_name !== null && (next.guest_name === "" || [...next.guest_name].length > 100 || SLOT_TEXT_CONTROL.test(next.guest_name))) {
      throw new AdminError("invalid");
    }
    if (next.person_id !== null && !this.s.people.some((p) => p.id === next.person_id)) throw new AdminError("not_found", "reference");
    if (row.person_id === next.person_id && row.guest_name === next.guest_name) return;
    // the slot_holder_change trigger: a new holder starts with no details
    const changed = (["person_id", "guest_name"] as const).filter((c) => row[c] !== next[c]);
    const cleared = Object.values(SLOT_DETAIL_COLUMN).filter((c) => (row[c] ?? null) !== null);
    for (const c of cleared) row[c] = null;
    Object.assign(row, next);
    this.audit("meeting_role_slots", id, "update", [...changed, ...cleared]);
    this.save();
  }

  async setRoleBooking(meetingId: string, mode: RoleBooking): Promise<void> {
    this.mustBeAdmin();
    const m = this.s.meetings.find((x) => x.id === meetingId);
    if (!m) throw new AdminError("not_found");
    const current = m.role_booking ?? "t360";
    if (current === mode) return;
    if (mode === "t360" && this.s.meeting_role_slots.some((r) => r.meeting_id === meetingId && (r.person_id !== null || r.guest_name !== null))) {
      throw new AdminError("invalid", "site_bookings_exist");
    }
    m.role_booking = mode;
    this.audit("meetings", meetingId, "update", ["role_booking"]);
    this.save();
  }

  async getAgendaPlan(meetingId: string): Promise<AgendaPlan | null> {
    const m = this.rows(this.s.meetings).find((x) => x.id === meetingId);
    const parsed = parseAgendaPlan(m?.agenda_plan ?? null);
    return parsed.ok ? structuredClone(parsed.plan) : null;
  }

  /** As the update with private.check_agenda_plan: the plan's shape, then each pairing a speaker and an evaluator slot of this meeting. */
  async saveAgendaPlan(meetingId: string, plan: AgendaPlan | null): Promise<void> {
    this.mustBeAdmin();
    const m = this.s.meetings.find((x) => x.id === meetingId);
    if (!m) throw new AdminError("not_found");
    const parsed = parseAgendaPlan(plan);
    if (!parsed.ok) throw new AdminError("invalid", parsed.part);
    if (parsed.plan) {
      const slots = this.s.meeting_role_slots.filter((r) => r.meeting_id === meetingId).map((r) => ({ id: r.id, roleName: r.role_name }));
      const speakers = new Set(speakerSlots(slots).map((s) => s.id));
      const evaluators = new Set(evaluatorSlots(slots).map((s) => s.id));
      if (parsed.plan.pairings.some((p) => !speakers.has(p.speaker) || !evaluators.has(p.evaluator))) throw new AdminError("invalid", "pairings");
    }
    const next = structuredClone(parsed.plan);
    if (JSON.stringify(m.agenda_plan ?? null) === JSON.stringify(next)) return;
    m.agenda_plan = next;
    this.audit("meetings", meetingId, "update", ["agenda_plan"]);
    this.save();
  }

  async t360SyncSummary(): Promise<T360SyncSummary> {
    const runs = [...this.rows(this.s.t360_sync_runs)].sort((a, b) => Date.parse(b.ran_at) - Date.parse(a.ran_at));
    const ok = runs.find((r) => r.outcome === "ok");
    // wrong-secret calls can come from anyone with the public key: never the last run
    const last = runs.find((r) => r.outcome !== "unauthorized");
    const hourAgo = this.now().getTime() - 3600_000;
    return {
      lastOkAt: ok ? new Date(ok.ran_at).toISOString() : null,
      lastRun: last && last.outcome !== "unauthorized" ? { ranAt: new Date(last.ran_at).toISOString(), outcome: last.outcome, errorCode: last.error_code } : null,
      wrongSecretLastHour: runs.filter((r) => r.outcome === "unauthorized" && Date.parse(r.ran_at) > hourAgo).length,
    };
  }

  async weeklyStatus(meetingId: string | null, now: Date): Promise<WeeklyStatus> {
    const runs = [...this.rows(this.s.weekly_email_runs ?? [])].sort((a, b) => Date.parse(b.ran_at) - Date.parse(a.ran_at));
    const last = runs[0];
    const log = meetingId ? this.rows(this.s.weekly_email_log ?? []).filter((r) => r.meeting_id === meetingId) : [];
    return {
      lastRun: last
        ? { ranAt: new Date(last.ran_at).toISOString(), outcome: last.outcome, meetingNumber: last.meeting_number, message: last.message, sent: last.sent, failed: last.failed, codes: [...last.error_codes] }
        : null,
      counts: countLog(
        log.map((r) => ({ message: r.message, status: r.status, updatedAt: new Date(r.updated_at).toISOString() })),
        now,
      ),
      emailsOff: this.rows(this.s.people).filter((p) => p.weekly_emails === false).map((p) => p.id),
    };
  }
  /** As admin_weekly_test_slot: at most 5 test sends per admin in 10 minutes. */
  async weeklyTestSlot(): Promise<boolean> {
    this.mustBeAdmin();
    const since = this.now().getTime() - 10 * 60_000;
    const recent = this.s.form_rate_limits.filter((r) => r.form === "weekly_test" && r.ip_hash === this.userId && Date.parse(r.created_at) > since);
    if (recent.length >= 5) return false;
    this.s.form_rate_limits.push({ form: "weekly_test", ip_hash: this.userId, created_at: this.now().toISOString() });
    this.store.persist();
    return true;
  }

  async listSpecialDays(): Promise<{ personId: string; days: SpecialDays }[]> {
    return this.rows(this.s.member_special_days).map((r) => ({ personId: r.person_id, days: specialDaysFromColumns(r) }));
  }

  async saveSpecialDays(personId: string, days: SpecialDays): Promise<void> {
    this.mustBeAdmin();
    if (!this.s.people.some((p) => p.id === personId)) throw new AdminError("not_found", "reference");
    fakeSaveSpecialDays(this.store, personId, days, this.userId, this.now().toISOString());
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
  private upsert<T extends { id: string }>(table: "awards" | "milestones" | "faqs" | "testimonials" | "officer_terms" | "club_resources", id: string | null, row: Omit<T, "id">): string {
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

  private remove(table: "awards" | "milestones" | "faqs" | "testimonials" | "officer_terms" | "club_resources", id: string): void {
    this.mustBeAdmin();
    const list = this.s[table] as unknown as { id: string }[];
    const i = list.findIndex((r) => r.id === id);
    if (i < 0) throw new AdminError("not_found");
    list.splice(i, 1);
    this.audit(table, id, "delete", []);
    this.save();
  }

  private reorder(table: "faqs" | "testimonials" | "club_resources", ids: string[]): void {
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

  async listResources(): Promise<AdminResource[]> {
    return this.rows(this.s.club_resources)
      .map(({ sort_order, ...r }) => ({ ...r, sortOrder: sort_order }))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async getResource(id: string): Promise<AdminResource | null> {
    return (await this.listResources()).find((r) => r.id === id) ?? null;
  }

  async saveResource(id: string | null, input: ResourceInput): Promise<string> {
    this.mustBeAdmin();
    const existing = id === null ? null : this.s.club_resources.find((r) => r.id === id);
    return this.upsert("club_resources", id, { ...input, sort_order: existing?.sort_order ?? this.nextOrder(this.s.club_resources) });
  }

  async deleteResource(id: string): Promise<void> {
    this.remove("club_resources", id);
  }

  async setResourceOrder(ids: string[]): Promise<void> {
    this.reorder("club_resources", ids);
  }

  private toTestimonial(t: FakeStore["state"]["testimonials"][number]): AdminTestimonial {
    return {
      id: t.id,
      personId: t.person_id,
      personName: this.personName(t.person_id),
      quote: t.quote,
      byline: t.byline ?? null,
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
      byline: input.byline,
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
    return { id: o.id, personId: o.person_id, personName: this.personName(o.person_id), role: o.role, termLabel: o.term_label, sortOrder: o.sort_order, note: o.note ?? null };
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
    if (input.note !== null && [...input.note].length > 400) throw new AdminError("invalid", "note");
    const existing = id === null ? null : this.s.officer_terms.find((o) => o.id === id);
    return this.upsert("officer_terms", id, {
      person_id: input.personId,
      role: input.role,
      term_label: input.termLabel,
      starts_on: existing?.starts_on ?? null,
      ends_on: existing?.ends_on ?? null,
      sort_order: input.sortOrder,
      note: input.note,
    });
  }

  async deleteOfficer(id: string): Promise<void> {
    this.remove("officer_terms", id);
  }

  private emailOf(userId: string | null): string | null {
    return FAKE_USERS.find((u) => u.id === userId)?.email ?? null;
  }

  /** public.admin_list_admins(): refuses a non-admin (42501), like the function. */
  // Storage ---------------------------------------------------------------------
  // As Supabase Storage with the policies in 20261202090400_storage.sql (admins only).

  private token(kind: "upload" | "read", bucket: MediaBucket, name: string, seconds: number): string {
    const token = this.newId();
    const expires = new Date(this.now().getTime() + seconds * 1000).toISOString();
    this.s.storage_tokens = this.s.storage_tokens.filter((t) => Date.parse(t.expires_at) > this.now().getTime());
    this.s.storage_tokens.push({ token, kind, bucket_id: bucket, name, expires_at: expires, actor: this.userId });
    return token;
  }

  async createUploadUrl(name: string): Promise<UploadTarget> {
    this.mustBeAdmin();
    joinPath("private-media", name);
    if (findObject(this.s, "private-media", name)) throw new AdminError("duplicate", "file");
    // Supabase signed upload URLs are valid for 2 hours.
    const token = this.token("upload", "private-media", name, 2 * 3600);
    this.save();
    return { url: fakeUploadUrl(name, token), name };
  }

  async fileInfo(bucket: MediaBucket, name: string): Promise<StoredFile | null> {
    const o = this.admin() ? findObject(this.s, bucket, name) : undefined;
    return o ? { size: o.size, contentType: o.content_type } : null;
  }

  async readFileStart(bucket: MediaBucket, name: string, bytes: number): Promise<Uint8Array | null> {
    const o = this.admin() ? findObject(this.s, bucket, name) : undefined;
    return o ? new Uint8Array(Buffer.from(o.data, "base64").subarray(0, bytes)) : null;
  }

  async moveFile(name: string, from: MediaBucket, to: MediaBucket): Promise<void> {
    this.mustBeAdmin();
    const o = findObject(this.s, from, name);
    if (!o) throw new AdminError("not_found", "file");
    if (from === to) return;
    if (findObject(this.s, to, name)) throw new AdminError("duplicate", "file");
    // ptc_admin_update: the new bucket and name must pass the same rule as an upload
    if (to === "public-media" && !publicFileAllowed(this.s, name)) throw new AdminError("storage_refused");
    o.bucket_id = to;
    this.audit("storage.objects", `${to}/${name}`, "update", ["bucket_id"]);
    this.save();
  }

  async removeFile(bucket: MediaBucket, name: string): Promise<void> {
    this.mustBeAdmin();
    const o = findObject(this.s, bucket, name);
    if (!o) return;
    this.s.storage_objects = this.s.storage_objects.filter((x) => x !== o);
    this.audit("storage.objects", `${bucket}/${name}`, "delete", ["bucket_id", "name"]);
    this.save();
  }

  async signedFileUrl(bucket: MediaBucket, name: string, seconds: number): Promise<string | null> {
    if (!this.admin() || !findObject(this.s, bucket, name)) return null;
    const token = this.token("read", bucket, name, Math.min(seconds, MEDIA_LIMITS.previewSeconds));
    this.save();
    return fakeSignedReadUrl(bucket, name, token);
  }

  // Photos ----------------------------------------------------------------------

  private toPhoto(p: FakePhotoRow): AdminPhoto {
    return {
      id: p.id,
      meetingId: p.meeting_id,
      meetingNumber: this.meetingNumber(p.meeting_id),
      storagePath: p.storage_path,
      caption: p.caption,
      altText: p.alt_text,
      consentConfirmed: p.consent_confirmed,
      published: p.published,
      sortOrder: p.sort_order,
      createdAt: p.created_at ?? "1970-01-01T00:00:00.000Z",
      kind: p.kind ?? "moment",
    };
  }

  async listPhotos(meetingId?: string): Promise<AdminPhoto[]> {
    const start = (id: string | null) => this.s.meetings.find((m) => m.id === id)?.starts_at ?? "";
    return this.rows(this.s.photos)
      .filter((p) => meetingId === undefined || p.meeting_id === meetingId)
      .sort((a, b) => (start(b.meeting_id) < start(a.meeting_id) ? -1 : start(b.meeting_id) > start(a.meeting_id) ? 1 : a.sort_order - b.sort_order))
      .map((p) => this.toPhoto(p));
  }

  async getPhoto(id: string): Promise<AdminPhoto | null> {
    const p = this.rows(this.s.photos).find((x) => x.id === id);
    return p ? this.toPhoto(p) : null;
  }

  /** The table checks: path rule, photos_public_needs_consent, text limits. */
  private checkPhoto(row: FakePhotoRow): void {
    if (!isStoredPath(row.storage_path)) throw new AdminError("invalid", "storage_path");
    if (!row.storage_path.startsWith("private-media/") && !row.consent_confirmed) throw new AdminError("invalid", "photos_public_needs_consent");
    if ((row.caption?.length ?? 0) > 300 || (row.alt_text?.length ?? 0) > 300) throw new AdminError("invalid");
    if (this.s.photos.some((p) => p.storage_path === row.storage_path && p.id !== row.id)) throw new AdminError("duplicate", "file");
    if (row.kind !== undefined && !PHOTO_KINDS.includes(row.kind)) throw new AdminError("invalid", "photos_kind_check");
    // photos_one_published_poster: a unique index on meeting_id where kind = 'poster' and published
    const isPoster = (p: FakePhotoRow) => p.kind === "poster" && p.published && p.meeting_id !== null;
    if (isPoster(row) && this.s.photos.some((p) => p.id !== row.id && isPoster(p) && p.meeting_id === row.meeting_id)) {
      throw new AdminError("duplicate", "poster");
    }
  }

  async insertPhoto(input: { meetingId: string; storagePath: string; caption: string | null; altText: string | null; kind?: PhotoKind }): Promise<string> {
    this.mustBeAdmin();
    if (!this.s.meetings.some((m) => m.id === input.meetingId)) throw new AdminError("not_found", "reference");
    const inMeeting = this.s.photos.filter((p) => p.meeting_id === input.meetingId);
    const row: FakePhotoRow = {
      id: this.newId(),
      meeting_id: input.meetingId,
      storage_path: input.storagePath,
      caption: input.caption,
      alt_text: input.altText,
      consent_confirmed: false,
      published: false,
      sort_order: inMeeting.reduce((max, p) => Math.max(max, p.sort_order + 1), 0),
      created_at: this.now().toISOString(),
      kind: input.kind ?? "moment",
    };
    this.checkPhoto(row);
    this.s.photos.push(row);
    this.audit("photos", row.id, "insert", ["meeting_id", "storage_path", "caption", "alt_text", "sort_order", "kind"]);
    this.save();
    return row.id;
  }

  async updatePhoto(id: string, patch: PhotoPatch): Promise<void> {
    this.mustBeAdmin();
    const row = this.s.photos.find((p) => p.id === id);
    if (!row) throw new AdminError("not_found");
    const next: FakePhotoRow = {
      ...row,
      ...(patch.storagePath !== undefined && { storage_path: patch.storagePath }),
      ...(patch.caption !== undefined && { caption: patch.caption }),
      ...(patch.altText !== undefined && { alt_text: patch.altText }),
      ...(patch.consentConfirmed !== undefined && { consent_confirmed: patch.consentConfirmed }),
      ...(patch.published !== undefined && { published: patch.published }),
      ...(patch.sortOrder !== undefined && { sort_order: patch.sortOrder }),
      ...(patch.kind !== undefined && { kind: patch.kind }),
    };
    // private.guard_public_file('storage_path', 'consent_confirmed') runs before the checks
    const lost = next.storage_path !== row.storage_path || (row.consent_confirmed && !next.consent_confirmed);
    if (lost && publicFileExists(this.s, row.storage_path)) throw new AdminError("public_file", "photo");
    this.checkPhoto(next);
    const cols = (Object.keys(next) as (keyof FakePhotoRow)[]).filter((k) => next[k] !== row[k]);
    Object.assign(row, next);
    if (cols.length > 0) this.audit("photos", id, "update", cols);
    this.save();
  }

  async deletePhoto(id: string): Promise<void> {
    this.mustBeAdmin();
    const row = this.s.photos.find((p) => p.id === id);
    if (!row) throw new AdminError("not_found");
    if (publicFileExists(this.s, row.storage_path)) throw new AdminError("public_file", "photo");
    this.s.photos = this.s.photos.filter((p) => p !== row);
    // milestones.photo_id on delete set null
    for (const m of this.s.milestones) if (m.photo_id === id) m.photo_id = null;
    this.audit("photos", id, "delete", ["id"]);
    this.save();
  }

  // Newsletters -----------------------------------------------------------------

  private toNewsletter(n: FakeNewsletterRow): AdminNewsletter {
    return { id: n.id, issueNumber: n.issue_number, title: n.title, publishedOn: n.published_on, pdfPath: n.pdf_path, coverPath: n.cover_path, published: n.published };
  }

  async listNewsletters(): Promise<AdminNewsletter[]> {
    return this.rows(this.s.newsletters)
      .sort((a, b) => b.issue_number - a.issue_number)
      .map((n) => this.toNewsletter(n));
  }

  async getNewsletter(id: string): Promise<AdminNewsletter | null> {
    const n = this.rows(this.s.newsletters).find((x) => x.id === id);
    return n ? this.toNewsletter(n) : null;
  }

  /** The table checks: unique issue number, title, path rule, newsletters_public_needs_published. */
  private checkNewsletter(row: FakeNewsletterRow): void {
    if (!Number.isInteger(row.issue_number) || row.issue_number < 1) throw new AdminError("invalid", "issue_number");
    const title = row.title.trim();
    if (title.length < 1 || title.length > 200) throw new AdminError("invalid", "title");
    for (const p of [row.pdf_path, row.cover_path]) {
      if (p !== null && !isStoredPath(p)) throw new AdminError("invalid", "path");
      if (p !== null && !row.published && !p.startsWith("private-media/")) throw new AdminError("invalid", "newsletters_public_needs_published");
    }
    if (this.s.newsletters.some((n) => n.issue_number === row.issue_number && n.id !== row.id)) throw new AdminError("duplicate", "issue_number");
  }

  async insertNewsletter(input: Omit<AdminNewsletter, "id">): Promise<string> {
    this.mustBeAdmin();
    const row: FakeNewsletterRow = {
      id: this.newId(),
      issue_number: input.issueNumber,
      title: input.title,
      published_on: input.publishedOn,
      pdf_path: input.pdfPath,
      cover_path: input.coverPath,
      published: input.published,
    };
    this.checkNewsletter(row);
    this.s.newsletters.push(row);
    this.audit("newsletters", row.id, "insert", ["issue_number", "title", "published_on", "pdf_path", "cover_path", "published"]);
    this.save();
    return row.id;
  }

  async updateNewsletter(id: string, patch: NewsletterPatch): Promise<void> {
    this.mustBeAdmin();
    const row = this.s.newsletters.find((n) => n.id === id);
    if (!row) throw new AdminError("not_found");
    const next: FakeNewsletterRow = {
      ...row,
      ...(patch.issueNumber !== undefined && { issue_number: patch.issueNumber }),
      ...(patch.title !== undefined && { title: patch.title }),
      ...(patch.publishedOn !== undefined && { published_on: patch.publishedOn }),
      ...(patch.pdfPath !== undefined && { pdf_path: patch.pdfPath }),
      ...(patch.coverPath !== undefined && { cover_path: patch.coverPath }),
      ...(patch.published !== undefined && { published: patch.published }),
    };
    // private.guard_newsletter_files() runs before the checks
    const unpublished = row.published && !next.published;
    const watched = [
      unpublished || next.pdf_path !== row.pdf_path ? row.pdf_path : null,
      unpublished || next.cover_path !== row.cover_path ? row.cover_path : null,
    ];
    if (watched.some((p) => publicFileExists(this.s, p))) throw new AdminError("public_file", "newsletter");
    this.checkNewsletter(next);
    const cols = (Object.keys(next) as (keyof FakeNewsletterRow)[]).filter((k) => next[k] !== row[k]);
    Object.assign(row, next);
    if (cols.length > 0) this.audit("newsletters", id, "update", cols);
    this.save();
  }

  async deleteNewsletter(id: string): Promise<void> {
    this.mustBeAdmin();
    const row = this.s.newsletters.find((n) => n.id === id);
    if (!row) throw new AdminError("not_found");
    if (publicFileExists(this.s, row.pdf_path) || publicFileExists(this.s, row.cover_path)) throw new AdminError("public_file", "newsletter");
    this.s.newsletters = this.s.newsletters.filter((n) => n !== row);
    this.audit("newsletters", id, "delete", ["id"]);
    this.save();
  }

  async listAdmins(): Promise<AdminRow[]> {
    this.mustBeAdmin();
    return [...this.s.admin_users]
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.user_id.localeCompare(b.user_id))
      .map((a) => ({ userId: a.user_id, email: this.emailOf(a.user_id), addedByEmail: this.emailOf(a.added_by), createdAt: a.created_at, ...fakeSecondStepOf(this.s, a) }));
  }

  /** public.admin_second_step_state() */
  async secondStepState(): Promise<SecondStepState | null> {
    return fakeSecondStepState(this.s, this.userId, this.secondStep);
  }

  /** public.admin_confirm_second_step() */
  async confirmSecondStep(userId: string): Promise<void> {
    fakeConfirmSecondStep(this.store, this.userId, this.secondStep, userId, this.now());
  }

  /** public.admin_require_second_step() */
  async requireSecondStep(): Promise<void> {
    fakeRequireSecondStep(this.store, this.userId, this.secondStep, this.now());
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
    if (this.s.admin_security.second_step_required && !rest.some((a) => fakeSecondStepConfirmed(this.s, a.user_id))) throw new AdminError("last_admin", "confirmed");
    this.s.admin_users = rest;
    fakeForgetCheckedSessions(this.s, userId);
    this.audit("admin_users", userId, "delete", ["user_id", "added_by"]);
    this.save();
  }

  /** admin_visitor_stats: a non-admin is refused (42501), as the function does. */
  async visitorStats(from: string, to: string): Promise<VisitorStats> {
    this.mustBeAdmin();
    return computeVisitorStats(this.s.site_visits ?? [], from, to);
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

function toPerson(p: FakePersonWithT360): Person {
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
    t360Name: p.t360_name ?? null,
  };
}
