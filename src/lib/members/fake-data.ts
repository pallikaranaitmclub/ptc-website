import { randomBytes, randomUUID } from "node:crypto";
import type { FakePersonRow, FakeRoleSlotRow, FakeStore } from "@/lib/forms/backend/fake";
import { publicFileExists } from "@/lib/media/fake-storage";
import { blockedByOneRole, slotKind, WITHDRAW_CLOSES_BEFORE_MS, type RoleDetails } from "@/lib/roles/site-booking";
import type { ClubResource } from "@/lib/resources/resources";
import { indiaDate } from "@/lib/forms/visit-dates";
import { cleanQuestion, type SavedQuestion } from "@/lib/table-topics/saved";
import { specialDaysFromColumns, type SpecialDays } from "@/lib/special-days/dates";
import { fakeSaveSpecialDays } from "@/lib/special-days/fake-store";
import { MEMBER_BIO_MAX, MemberError, type MemberData, type MemberProfile, type MemberProfileInput, type MyRole } from "./types";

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

/** meeting_role_slots detail columns, in table order, and the RoleDetails key of each. */
const DETAIL_COLUMNS = [
  ["speech_title", "speechTitle"],
  ["pathways_path", "pathwaysPath"],
  ["pathways_level", "pathwaysLevel"],
  ["project", "project"],
  ["minutes_min", "minutesMin"],
  ["minutes_max", "minutesMax"],
  ["word", "word"],
  ["idiom", "idiom"],
  ["quote", "quote"],
  ["theme", "theme"],
] as const;
type DetailColumn = (typeof DETAIL_COLUMNS)[number][0];

// As private.slot_detail_text: spaces collapse, blank is none; control or format characters, or too long, is invalid.
const BAD_CHARS = /[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;
function detailText(value: string | null, max: number): string | null {
  const v = value === null ? null : value.replace(/[ \t\r\n]+/g, " ").trim() || null;
  if (v !== null && (BAD_CHARS.test(v) || [...v].length > max)) throw new MemberError("invalid");
  return v;
}
const between = (n: number | null, lo: number, hi: number) => n === null || (Number.isInteger(n) && n >= lo && n <= hi);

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

  // Weekly meeting emails, as member_weekly_emails() and member_set_weekly_emails() (20261219090000_weekly_emails.sql).

  async myWeeklyEmails(): Promise<boolean | null> {
    const p = this.own();
    return p ? (p.weekly_emails ?? true) : null;
  }

  async setMyWeeklyEmails(on: boolean): Promise<void> {
    const p = this.person();
    if ((p.weekly_emails ?? true) === on) return;
    p.weekly_emails = on;
    this.store.state.audit_log.push({ actor: this.userId, table_name: "people", row_id: p.id, action: "update", changed_columns: ["weekly_emails"], at: this.now().toISOString() });
    this.store.persist();
  }

  /** As member_club_resources() (20261226100000_club_resources.sql). */
  async clubResources(): Promise<ClubResource[]> {
    if (!this.own()) return [];
    return this.store.state.club_resources
      .filter((r) => r.published)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(({ id, category, title, url, note }) => ({ id, category, title, url, note }));
  }

  // Saved Table Topics questions, as the member_*_table_topics_question(s) functions (20261226140000_table_topics_questions.sql).

  private isAdmin(): boolean {
    return this.store.state.admin_users.some((a) => a.user_id === this.userId);
  }

  async tableTopicsQuestions(): Promise<SavedQuestion[]> {
    const me = this.own();
    if (!me) return [];
    return [...this.store.state.table_topics_questions]
      .sort((a, b) => (a.asked_on < b.asked_on ? 1 : a.asked_on > b.asked_on ? -1 : 0))
      .map((q) => ({ id: q.id, question: q.question, askedOn: q.asked_on, canRemove: q.added_by === me.id || this.isAdmin() }));
  }

  async addTableTopicsQuestion(raw: string): Promise<void> {
    const me = this.own();
    if (!me) throw new MemberError("not_linked");
    const question = cleanQuestion(raw);
    if (!question) throw new MemberError("invalid");
    const list = this.store.state.table_topics_questions;
    if (list.some((q) => q.question.toLowerCase() === question.toLowerCase())) throw new MemberError("already_saved");
    list.push({ id: randomUUID(), question, asked_on: indiaDate(this.now()), added_by: me.id });
    this.store.persist();
  }

  async removeTableTopicsQuestion(id: string): Promise<void> {
    const me = this.own();
    if (!me) throw new MemberError("not_linked");
    const s = this.store.state;
    s.table_topics_questions = s.table_topics_questions.filter((q) => q.id !== id || !(q.added_by === me.id || this.isAdmin()));
    this.store.persist();
  }

  // Birthday and anniversary, as member_special_days() and member_set_special_days() (20261225090000_special_days.sql).

  async mySpecialDays(): Promise<SpecialDays | null> {
    const p = this.own();
    return p ? specialDaysFromColumns(this.store.state.member_special_days.find((r) => r.person_id === p.id)) : null;
  }

  async setMySpecialDays(days: SpecialDays): Promise<void> {
    fakeSaveSpecialDays(this.store, this.person().id, days, this.userId, this.now().toISOString());
  }

  /** As member_invite_code() (20261220090000_guest_invites.sql); the database makes a code for every person, the fake on first use. */
  async myInviteCode(): Promise<string | null> {
    const p = this.own();
    if (!p) return null;
    const s = this.store.state;
    let row = s.invite_codes.find((c) => c.person_id === p.id);
    if (!row) {
      row = { person_id: p.id, code: randomBytes(8).toString("hex") };
      s.invite_codes.push(row);
      this.store.persist();
    }
    return row.code;
  }

  // Role booking on the website, as the member_* functions of 20261216090000_site_role_booking.sql.

  private person(): FakePersonRow {
    const p = this.own();
    if (!p) throw new MemberError("not_linked");
    return p;
  }

  /** The slot and its meeting, only for a published meeting booked on the website. */
  private siteSlot(slotId: string) {
    const slot = this.store.state.meeting_role_slots.find((x) => x.id === slotId);
    const meeting = slot && this.store.state.meetings.find((m) => m.id === slot.meeting_id && m.status === "published" && m.role_booking === "site");
    if (!slot || !meeting) throw new MemberError("slot_not_found");
    return { slot, startsAt: Date.parse(meeting.starts_at) };
  }

  private auditSlot(slot: FakeRoleSlotRow, columns: string[]): void {
    if (columns.length === 0) return;
    this.store.state.audit_log.push({ actor: this.userId, table_name: "meeting_role_slots", row_id: slot.id, action: "update", changed_columns: columns, at: this.now().toISOString() });
  }

  async myRoles(): Promise<MyRole[]> {
    const p = this.own();
    if (!p) return [];
    const now = this.now().getTime();
    const { meetings, meeting_role_slots } = this.store.state;
    return meeting_role_slots
      .flatMap((s) => {
        const m = meetings.find((x) => x.id === s.meeting_id);
        if (s.person_id !== p.id || !m || m.status !== "published" || m.role_booking !== "site" || Date.parse(m.ends_at ?? m.starts_at) <= now) return [];
        const details = Object.fromEntries(DETAIL_COLUMNS.map(([col, key]) => [key, s[col] ?? null])) as RoleDetails;
        return [{ slotId: s.id, meetingNumber: m.number, startsAt: new Date(m.starts_at).toISOString(), roleName: s.role_name, details }];
      })
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || (a.roleName < b.roleName ? -1 : a.roleName > b.roleName ? 1 : 0));
  }

  async bookRole(slotId: string): Promise<void> {
    const p = this.person();
    const { slot, startsAt } = this.siteSlot(slotId);
    if (this.now().getTime() >= startsAt) throw new MemberError("meeting_started");
    if (slot.person_id === p.id) return;
    if (slot.person_id !== null || slot.guest_name !== null) throw new MemberError("just_taken");
    const held = this.store.state.meeting_role_slots.filter((x) => x.meeting_id === slot.meeting_id && x.person_id === p.id).map((x) => x.role_name);
    if (blockedByOneRole(slot.role_name, held)) throw new MemberError("already_has_role");
    slot.person_id = p.id;
    this.auditSlot(slot, ["person_id"]);
    this.store.persist();
  }

  async withdrawRole(slotId: string): Promise<void> {
    const p = this.person();
    const { slot, startsAt } = this.siteSlot(slotId);
    if (slot.person_id !== p.id) throw new MemberError("not_your_role");
    const now = this.now().getTime();
    if (now >= startsAt) throw new MemberError("meeting_started");
    if (now >= startsAt - WITHDRAW_CLOSES_BEFORE_MS) throw new MemberError("withdraw_closed");
    // the slot_holder_change trigger clears the details with the holder
    const cleared = DETAIL_COLUMNS.map(([col]) => col).filter((col) => (slot[col] ?? null) !== null);
    for (const col of cleared) slot[col] = null;
    slot.person_id = null;
    this.auditSlot(slot, ["person_id", ...cleared]);
    this.store.persist();
  }

  async updateRoleDetails(slotId: string, d: RoleDetails): Promise<void> {
    const p = this.person();
    const { slot, startsAt } = this.siteSlot(slotId);
    if (slot.person_id !== p.id) throw new MemberError("not_your_role");
    if (this.now().getTime() >= startsAt) throw new MemberError("meeting_started");
    const next: Record<DetailColumn, string | number | null> = {
      speech_title: detailText(d.speechTitle, 150),
      pathways_path: detailText(d.pathwaysPath, 150),
      pathways_level: d.pathwaysLevel,
      project: detailText(d.project, 150),
      minutes_min: d.minutesMin,
      minutes_max: d.minutesMax,
      word: detailText(d.word, 50),
      idiom: detailText(d.idiom, 150),
      quote: detailText(d.quote, 150),
      theme: detailText(d.theme, 150),
    };
    if (!between(d.pathwaysLevel, 1, 5) || !between(d.minutesMin, 1, 60) || !between(d.minutesMax, 1, 60)) throw new MemberError("invalid");
    if (d.minutesMin !== null && d.minutesMax !== null && d.minutesMin > d.minutesMax) throw new MemberError("invalid");
    const kind = slotKind(slot.role_name);
    const set = (cols: DetailColumn[]) => cols.some((c) => next[c] !== null);
    if (kind !== "speech" && set(["speech_title", "pathways_path", "pathways_level", "project", "minutes_min", "minutes_max"])) throw new MemberError("invalid");
    if (kind !== "grammarian" && set(["word", "idiom", "quote"])) throw new MemberError("invalid");
    if (kind !== "tmod" && set(["theme"])) throw new MemberError("invalid");
    const changed = DETAIL_COLUMNS.map(([col]) => col).filter((col) => (slot[col] ?? null) !== next[col]);
    Object.assign(slot, next);
    this.auditSlot(slot, changed);
    this.store.persist();
  }
}
