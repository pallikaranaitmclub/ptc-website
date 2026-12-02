import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { agendaFromJson } from "./fake-data";
import {
  AdminError,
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
