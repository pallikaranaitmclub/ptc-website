import { describe, expect, it } from "vitest";
import { FakeFormsBackend, FakeStore, type FakeState } from "@/lib/forms/backend/fake";
import { FakeAdminData, type RoleBoardFakeTables } from "./fake-data";
import { FAKE_ADMIN, FAKE_HELPER, FAKE_MEMBER, FAKE_UNCONFIRMED } from "./fake-users";
import { isAdminError } from "./types";

const P1 = "11111111-0000-4000-8000-000000000001";
const W1 = "22222222-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-02T05:30:00.000Z");

function setup(extra: Partial<FakeState> = {}) {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }],
    guestbook_entries: [
      { id: W1, display_name: "Pending Test", message: "Waiting", relation: null, status: "pending", created_at: "2026-12-01T10:00:00.000Z" },
    ],
    people: [
      {
        id: P1,
        full_name: "Guest Test",
        bio: null,
        photo_path: null,
        phone: "+91 90000 00042",
        email: "guest.test@example.com",
        consent_profile: true,
        consent_photo: false,
        consent_phone: false,
        consent_email: false,
      },
    ],
    ...extra,
  });
  const admin = new FakeAdminData(store, FAKE_ADMIN.id, () => NOW);
  const member = new FakeAdminData(store, FAKE_MEMBER.id, () => NOW);
  const doors = new FakeFormsBackend({ store, gateSecret: "x", now: () => NOW });
  return { store, admin, member, doors };
}

async function refusal(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return isAdminError(e) ? e.code : "other";
  }
  return "none";
}

describe("FakeAdminData mirrors RLS", () => {
  it("a non-admin reads nothing and every write is refused", async () => {
    const { member } = setup();
    expect(await member.isAdmin()).toBe(false);
    expect(await member.listWishes("pending")).toEqual([]);
    expect(await member.listPeople()).toEqual([]);
    expect(await member.counts()).toEqual({ pendingWishes: 0, newGuests: 0, newMessages: 0 });
    expect(await refusal(member.setWishStatus(W1, "approved"))).toBe("not_allowed");
    expect(await refusal(member.addAdminByEmail(FAKE_MEMBER.email))).toBe("not_allowed");
  });
});

describe("A4 guestbook approval", () => {
  it("approve makes the wish public through the read door; reject keeps it hidden; counts follow", async () => {
    const { admin, doors, store } = setup();
    expect((await admin.counts()).pendingWishes).toBe(1);
    expect(await doors.publicGuestbook(20, 0)).toEqual([]);
    const w = await admin.setWishStatus(W1, "approved");
    expect(w.status).toBe("approved");
    expect((await doors.publicGuestbook(20, 0)).map((g) => g.display_name)).toEqual(["Pending Test"]);
    expect((await admin.counts()).pendingWishes).toBe(0);
    // reviewer stamp, as the database trigger
    expect(store.state.guestbook_entries[0].reviewed_by).toBe(FAKE_ADMIN.id);
    await admin.setWishStatus(W1, "rejected");
    expect(await doors.publicGuestbook(20, 0)).toEqual([]);
    // audit rows hold column names only
    expect(store.state.audit_log.at(-1)).toMatchObject({ actor: FAKE_ADMIN.id, table_name: "guestbook_entries", action: "update" });
    expect(JSON.stringify(store.state.audit_log)).not.toContain("Waiting");
  });
});

describe("A6 consent masking", () => {
  it("the phone reaches the read door only with Show phone on", async () => {
    const { admin, doors, store } = setup();
    const id = await admin.saveMeeting(null, {
      number: 105,
      title: "Meeting #105",
      theme: null,
      startsAt: "2026-12-03T10:30:00.000Z",
      endsAt: "2026-12-03T12:30:00.000Z",
      status: "published",
      kind: "milestone",
      agenda: [],
      recap: null,
      venueOverride: null,
    });
    await admin.setMeetingGuests(id, [{ personId: P1, roleLabel: "Chief Guest", message: "A message from the guest.\nSecond line." }]);
    expect(await admin.listMeetingGuests(id)).toEqual([{ personId: P1, roleLabel: "Chief Guest", message: "A message from the guest.\nSecond line." }]);
    expect(store.state.audit_log.at(-1)).toMatchObject({ table_name: "meeting_guests", changed_columns: expect.arrayContaining(["message"]) });
    expect(JSON.stringify(store.state.audit_log)).not.toContain("A message from the guest");
    const guestOf = async () => (await doors.publicCelebration())?.chief_guests[0];
    expect((await guestOf())?.phone).toBeNull();
    const p = (await admin.getPerson(P1))!;
    await admin.savePerson(P1, { ...p, consentPhone: true });
    expect((await guestOf())?.phone).toBe("+91 90000 00042");
    expect((await guestOf())?.email).toBeNull();
    expect((await guestOf())?.message).toBe("A message from the guest.\nSecond line.");
    await admin.savePerson(P1, { ...p, consentProfile: false, consentPhone: true });
    expect(await guestOf()).toBeUndefined();
    expect(JSON.stringify(await doors.publicMeeting(105))).not.toContain("A message from the guest");
  });
});

describe("A8 team", () => {
  it("adds an admin by email and removes one; the last admin cannot be removed; added_by is the acting admin", async () => {
    const { admin, store } = setup();
    await admin.addAdminByEmail(`  ${FAKE_HELPER.email.toUpperCase()} `);
    expect(store.state.admin_users.find((a) => a.user_id === FAKE_HELPER.id)?.added_by).toBe(FAKE_ADMIN.id);
    expect(store.state.audit_log.filter((l) => l.table_name === "admin_users" && l.row_id === FAKE_HELPER.id)).toHaveLength(1);
    // already an admin: nothing happens, no second audit row
    await admin.addAdminByEmail(FAKE_HELPER.email);
    expect(store.state.admin_users.filter((a) => a.user_id === FAKE_HELPER.id)).toHaveLength(1);
    expect(store.state.audit_log.filter((l) => l.table_name === "admin_users" && l.row_id === FAKE_HELPER.id)).toHaveLength(1);
    await admin.removeAdmin(FAKE_HELPER.id);
    expect(await refusal(admin.removeAdmin(FAKE_ADMIN.id))).toBe("last_admin");
    expect((await admin.listAdmins()).map((a) => a.userId)).toEqual([FAKE_ADMIN.id]);
  });

  it("an unknown and an unconfirmed email give the same refusal", async () => {
    const { admin, store } = setup();
    for (const email of ["nobody.test@example.com", FAKE_UNCONFIRMED.email, ""]) {
      const e = await admin.addAdminByEmail(email).then(
        () => null,
        (err: unknown) => err,
      );
      expect(isAdminError(e) && [e.code, e.detail]).toEqual(["not_found", "no_confirmed_user"]);
    }
    expect(store.state.admin_users).toHaveLength(1);
  });

  it("lists admins with their emails and who added them", async () => {
    const { admin } = setup();
    await admin.addAdminByEmail(FAKE_HELPER.email);
    expect((await admin.listAdmins()).map((a) => [a.email, a.addedByEmail])).toEqual([
      [FAKE_ADMIN.email, null],
      [FAKE_HELPER.email, FAKE_ADMIN.email],
    ]);
  });

  it("a non-admin cannot add by email or list admins (42501)", async () => {
    const { member } = setup();
    expect(await refusal(member.addAdminByEmail(FAKE_MEMBER.email))).toBe("not_allowed");
    expect(await refusal(member.listAdmins())).toBe("not_allowed");
  });
});

describe("A9 handled toggles and lists", () => {
  it("guest registrations and messages list newest first and keep the handled flag", async () => {
    const g = (id: string, at: string) => ({
      id,
      full_name: `Guest ${id.slice(-1)}`,
      phone: "90000 00001",
      email: null,
      visit_date: "2026-12-06",
      heard_from: null,
      consent_at: at,
      alert_status: "sent" as const,
      created_at: at,
    });
    const { admin } = setup({
      guest_registrations: [g("33333333-0000-4000-8000-000000000001", "2026-12-01T00:00:00.000Z"), g("33333333-0000-4000-8000-000000000002", "2026-12-02T00:00:00.000Z")],
    });
    const list = await admin.listGuestRegistrations();
    expect(list.map((x) => x.fullName)).toEqual(["Guest 2", "Guest 1"]);
    expect((await admin.counts()).newGuests).toBe(2);
    await admin.setGuestHandled(list[0].id, true);
    expect((await admin.listGuestRegistrations())[0].handled).toBe(true);
    expect((await admin.counts()).newGuests).toBe(1);
  });

  it("deleting a guest registration removes it, logs it, and refuses an unknown id", async () => {
    const at = "2026-12-01T00:00:00.000Z";
    const g = (id: string, name: string) => ({
      id,
      full_name: name,
      phone: "+919000000099",
      email: null,
      visit_date: "2026-12-06",
      heard_from: null,
      consent_at: at,
      alert_status: "sent" as const,
      created_at: at,
    });
    const { admin, store } = setup({
      guest_registrations: [g("33333333-0000-4000-8000-000000000011", "Keep Me"), g("33333333-0000-4000-8000-000000000012", "Delete Me")],
    });
    await admin.deleteGuest("33333333-0000-4000-8000-000000000012");
    expect((await admin.listGuestRegistrations()).map((x) => x.fullName)).toEqual(["Keep Me"]);
    expect(store.state.audit_log.at(-1)).toMatchObject({ table_name: "guest_registrations", action: "delete" });
    await expect(admin.deleteGuest("33333333-0000-4000-8000-000000000012")).rejects.toMatchObject({ code: "not_found" });
  });

  it("meeting numbers are unique", async () => {
    const { admin } = setup();
    const m = {
      number: 200,
      title: "Meeting #200",
      theme: null,
      startsAt: "2027-01-03T10:30:00.000Z",
      endsAt: null,
      status: "draft" as const,
      kind: "regular" as const,
      agenda: [],
      recap: null,
      venueOverride: null,
    };
    await admin.saveMeeting(null, m);
    expect(await refusal(admin.saveMeeting(null, m))).toBe("duplicate");
  });
});

describe("Wave 2 club tables mirror RLS", () => {
  it("a non-admin reads no awards, milestones, FAQs, testimonials or officers and cannot write any", async () => {
    const { member, admin } = setup();
    await admin.saveFaq(null, { question: "Q?", answer: "A.", published: true });
    expect(await member.listFaqs()).toEqual([]);
    expect(await member.listAwards()).toEqual([]);
    expect(await member.listMilestones()).toEqual([]);
    expect(await member.listTestimonials()).toEqual([]);
    expect(await member.listOfficers()).toEqual([]);
    expect(await refusal(member.saveFaq(null, { question: "Q?", answer: "A.", published: true }))).toBe("not_allowed");
    expect(await refusal(member.saveAward(null, { personId: P1, meetingId: null, category: "contest", title: "T", awardedOn: "2026-12-01", published: true }))).toBe("not_allowed");
    expect(await refusal(member.saveMilestone(null, { happenedOn: "2026-12-01", title: "T", body: null, kind: "other", meetingId: null, published: true }))).toBe("not_allowed");
    expect(await refusal(member.saveTestimonial(null, { personId: P1, quote: "Q", byline: null, consent: true, published: true }))).toBe("not_allowed");
    expect(await refusal(member.saveOfficer(null, { personId: P1, role: "President", termLabel: "2026-27", sortOrder: 0, note: "A note" }))).toBe("not_allowed");
    expect(await refusal(member.deleteFaq((await admin.listFaqs())[0].id))).toBe("not_allowed");
  });

  it("every club change writes an audit row with column names only", async () => {
    const { admin, store } = setup();
    const id = await admin.saveAward(null, { personId: P1, meetingId: null, category: "contest", title: "Winner", awardedOn: "2026-12-01", published: true });
    await admin.deleteAward(id);
    const rows = store.state.audit_log.filter((a) => a.table_name === "awards");
    expect(rows.map((r) => r.action)).toEqual(["insert", "delete"]);
    expect(JSON.stringify(rows)).not.toContain("Winner");
  });
});

describe("officer notes (L3)", () => {
  it("saves, reads and clears an officer's note; the note follows the person's consent in the read door", async () => {
    const { admin, doors, store } = setup();
    const id = await admin.saveOfficer(null, { personId: P1, role: "Secretary", termLabel: "2026-27", sortOrder: 4, note: "Line one\nLine two" });
    expect((await admin.getOfficer(id))?.note).toBe("Line one\nLine two");
    expect((await admin.listOfficers())[0].note).toBe("Line one\nLine two");
    expect((await doors.publicExcom())[0].note).toBe("Line one\nLine two");
    expect(JSON.stringify(store.state.audit_log)).not.toContain("Line one");
    await admin.saveOfficer(id, { personId: P1, role: "Secretary", termLabel: "2026-27", sortOrder: 4, note: null });
    expect((await admin.getOfficer(id))?.note).toBeNull();
    expect((await doors.publicExcom())[0].note).toBeNull();
    const p = (await admin.getPerson(P1))!;
    await admin.saveOfficer(id, { personId: P1, role: "Secretary", termLabel: "2026-27", sortOrder: 4, note: "Back" });
    await admin.savePerson(P1, { ...p, consentProfile: false });
    expect(await doors.publicExcom()).toEqual([]);
  });
});

describe("Name in T360 on a person (AC9)", () => {
  const base = { kind: "member" as const, bio: null, phone: null, email: null, consentProfile: false, consentPhoto: false, consentPhone: false, consentEmail: false };

  it("saves, reads and clears it; a caller that leaves it out keeps it", async () => {
    const { admin, store } = setup();
    const p = (await admin.getPerson(P1))!;
    expect(p.t360Name).toBeNull();
    await admin.savePerson(P1, { ...p, t360Name: "Invented T360 Name" });
    expect((await admin.getPerson(P1))?.t360Name).toBe("Invented T360 Name");
    const current = (await admin.getPerson(P1))!;
    await admin.savePerson(P1, { ...current, t360Name: undefined });
    expect((await admin.getPerson(P1))?.t360Name).toBe("Invented T360 Name");
    expect(JSON.stringify(store.state.audit_log)).not.toContain("Invented T360 Name");
    await admin.savePerson(P1, { ...p, t360Name: null });
    expect((await admin.getPerson(P1))?.t360Name).toBeNull();
  });

  it("is unique ignoring case and extra spaces, as the database's unique index", async () => {
    const { admin } = setup();
    const p = (await admin.getPerson(P1))!;
    await admin.savePerson(P1, { ...p, t360Name: "Invented T360 Name" });
    expect(await refusal(admin.savePerson(null, { ...base, fullName: "Second Test", t360Name: "  invented   t360 NAME " }))).toBe("duplicate");
    await admin.savePerson(P1, { ...p, t360Name: "invented t360 name" }); // the same person may change the spelling
    await admin.savePerson(null, { ...base, fullName: "Second Test", t360Name: "Another Invented Name" });
    expect((await admin.listPeople()).map((x) => x.t360Name).sort()).toEqual(["Another Invented Name", "invented t360 name"]);
  });

  it("refuses what the database checks refuse (over 100 characters, control and bidi format characters)", async () => {
    const { admin } = setup();
    expect(await refusal(admin.savePerson(null, { ...base, fullName: "Long Test", t360Name: "n".repeat(101) }))).toBe("invalid");
    expect(await refusal(admin.savePerson(null, { ...base, fullName: "Line Test", t360Name: "Two\nLines" }))).toBe("invalid");
    expect(await refusal(admin.savePerson(null, { ...base, fullName: "Bidi Test", t360Name: "Invented\u202eName" }))).toBe("invalid");
  });
});

describe("role board reads (AC8)", () => {
  const T1 = "aaaaaaaa-0000-4000-8000-000000000001";
  const T2 = "aaaaaaaa-0000-4000-8000-000000000002";
  const tables = (): RoleBoardFakeTables => ({
    t360_meetings: [
      { t360_meeting_id: T2, meeting_date: "2026-12-27", t360_number: null, start_time: null, end_time: null, agenda_url: null },
      { t360_meeting_id: T1, meeting_date: "2026-12-20", t360_number: 105, start_time: "16:00:00", end_time: "18:00:00", agenda_url: null },
    ],
    meeting_roles: [
      { id: "bbbbbbbb-0000-4000-8000-000000000001", t360_role_id: "cccccccc-0000-4000-8000-000000000001", t360_meeting_id: T1, role_name: "Timer", classification: "Tag roles", status: "booked", t360_name: "Raw Name Test", person_id: P1 },
      { id: "bbbbbbbb-0000-4000-8000-000000000002", t360_role_id: "cccccccc-0000-4000-8000-000000000002", t360_meeting_id: T1, role_name: "Grammarian", classification: null, status: "booked", t360_name: "Unlinked Test", person_id: null },
      { id: "bbbbbbbb-0000-4000-8000-000000000003", t360_role_id: "cccccccc-0000-4000-8000-000000000003", t360_meeting_id: T2, role_name: "Timer", classification: null, status: "open", t360_name: null, person_id: null },
    ],
    t360_sync_runs: [
      { id: 1, ran_at: "2026-12-11T02:31:00.000Z", outcome: "ok", meetings: 2, roles: 3, error_code: null },
      { id: 2, ran_at: "2026-12-11T05:31:00.000Z", outcome: "refused", meetings: 0, roles: 0, error_code: "bad_agenda_url" },
    ],
  });

  it("an admin reads the T360 meetings by date, the roles of the asked meetings with the linked person's name, and the newest runs", async () => {
    const { admin, store } = setup();
    Object.assign(store.state, tables());
    expect((await admin.listT360Meetings()).map((m) => [m.meetingDate, m.number])).toEqual([
      ["2026-12-20", 105],
      ["2026-12-27", null],
    ]);
    expect(await admin.listMeetingRoles([T1])).toEqual([
      { id: "bbbbbbbb-0000-4000-8000-000000000001", t360RoleId: "cccccccc-0000-4000-8000-000000000001", t360MeetingId: T1, roleName: "Timer", classification: "Tag roles", status: "booked", t360Name: "Raw Name Test", personId: P1, personName: "Guest Test" },
      { id: "bbbbbbbb-0000-4000-8000-000000000002", t360RoleId: "cccccccc-0000-4000-8000-000000000002", t360MeetingId: T1, roleName: "Grammarian", classification: null, status: "booked", t360Name: "Unlinked Test", personId: null, personName: null },
    ]);
    expect(await admin.listMeetingRoles([])).toEqual([]);
    expect(await admin.t360SyncSummary()).toEqual({
      lastOkAt: "2026-12-11T02:31:00.000Z",
      lastRun: { ranAt: "2026-12-11T05:31:00.000Z", outcome: "refused", errorCode: "bad_agenda_url" },
      wrongSecretLastHour: 0,
    });
  });

  it("wrong-secret calls are never the last run; only those of the last hour are counted", async () => {
    const { admin, store } = setup();
    Object.assign(store.state, tables());
    // NOW is 2026-12-02T05:30Z; runs dated relative to it
    store.state.t360_sync_runs = [
      { id: 1, ran_at: "2026-12-02T02:31:00.000Z", outcome: "ok", meetings: 2, roles: 3, error_code: null },
      { id: 2, ran_at: "2026-12-02T03:00:00.000Z", outcome: "refused", meetings: 0, roles: 0, error_code: "no_roles" },
      { id: 3, ran_at: "2026-12-02T04:29:00.000Z", outcome: "unauthorized", meetings: 0, roles: 0, error_code: "bad_secret" }, // over an hour ago
      { id: 4, ran_at: "2026-12-02T04:31:00.000Z", outcome: "unauthorized", meetings: 0, roles: 0, error_code: "bad_secret" },
      { id: 5, ran_at: "2026-12-02T05:29:00.000Z", outcome: "unauthorized", meetings: 0, roles: 0, error_code: "bad_secret" },
    ];
    expect(await admin.t360SyncSummary()).toEqual({
      lastOkAt: "2026-12-02T02:31:00.000Z",
      lastRun: { ranAt: "2026-12-02T03:00:00.000Z", outcome: "refused", errorCode: "no_roles" },
      wrongSecretLastHour: 2,
    });
    store.state.t360_sync_runs = store.state.t360_sync_runs.filter((r) => r.outcome === "unauthorized");
    expect(await admin.t360SyncSummary()).toEqual({ lastOkAt: null, lastRun: null, wrongSecretLastHour: 2 });
  });

  it("with no tables yet (an older fake store) there is nothing and the sync has never run", async () => {
    const { admin } = setup();
    expect(await admin.listT360Meetings()).toEqual([]);
    expect(await admin.listMeetingRoles([T1])).toEqual([]);
    expect(await admin.t360SyncSummary()).toEqual({ lastOkAt: null, lastRun: null, wrongSecretLastHour: 0 });
  });

  it("a non-admin reads nothing (RLS)", async () => {
    const { member, store } = setup();
    Object.assign(store.state, tables());
    expect(await member.listT360Meetings()).toEqual([]);
    expect(await member.listMeetingRoles([T1, T2])).toEqual([]);
    expect(await member.t360SyncSummary()).toEqual({ lastOkAt: null, lastRun: null, wrongSecretLastHour: 0 });
  });
});

describe("weekly emails status (weekly_email_runs, weekly_email_log)", () => {
  const M1 = "33333333-0000-4000-8000-000000000001";
  const M2 = "33333333-0000-4000-8000-000000000002";
  const P2 = "11111111-0000-4000-8000-000000000002";
  const tables = (): Partial<FakeState> => ({
    weekly_email_runs: [
      { id: 1, ran_at: "2026-12-01T13:00:00.000Z", outcome: "ok", meeting_number: 105, message: "roles_open", sent: 2, failed: 0, error_codes: [] },
      { id: 2, ran_at: "2026-12-02T13:00:00.000Z", outcome: "some_failed", meeting_number: 105, message: "still_open", sent: 1, failed: 1, error_codes: ["resend_422"] },
    ],
    weekly_email_log: [
      { id: 1, meeting_id: M1, message: "roles_open", person_id: P1, status: "sent", error_code: null, attempts: 1, updated_at: "2026-12-01T13:00:00.000Z" },
      { id: 2, meeting_id: M1, message: "roles_open", person_id: P2, status: "sent", error_code: null, attempts: 1, updated_at: "2026-12-01T13:00:00.000Z" },
      { id: 3, meeting_id: M1, message: "still_open", person_id: P2, status: "failed", error_code: "resend_422", attempts: 1, updated_at: "2026-12-02T13:00:00.000Z" },
      { id: 4, meeting_id: M1, message: "still_open", person_id: P1, status: "sending", error_code: null, attempts: 1, updated_at: "2026-12-02T05:20:00.000Z" },
      { id: 6, meeting_id: M1, message: "details", person_id: P1, status: "sending", error_code: null, attempts: 1, updated_at: "2026-12-02T05:10:00.000Z" },
      { id: 5, meeting_id: M2, message: "roles_open", person_id: P1, status: "sent", error_code: null, attempts: 1, updated_at: "2026-12-01T13:00:00.000Z" },
    ],
  });

  it("an admin reads the newest run, the meeting's send counts by message, and who turned the emails off", async () => {
    const { admin, store } = setup(tables());
    store.state.people[0].weekly_emails = false;
    // NOW is 05:30: the still_open row went sending 10 minutes ago (in progress); the details row 20 minutes ago (stuck: failed).
    expect(await admin.weeklyStatus(M1, NOW)).toEqual({
      lastRun: { ranAt: "2026-12-02T13:00:00.000Z", outcome: "some_failed", meetingNumber: 105, message: "still_open", sent: 1, failed: 1, codes: ["resend_422"] },
      counts: [
        { message: "roles_open", sent: 2, failed: 0, sending: 0 },
        { message: "still_open", sent: 0, failed: 1, sending: 1 },
        { message: "details", sent: 0, failed: 1, sending: 0 },
      ],
      emailsOff: [P1],
    });
    expect((await admin.weeklyStatus(null, NOW)).counts).toEqual([]);
  });

  it("with no tables yet there is no run; a non-admin reads nothing (RLS)", async () => {
    expect(await setup().admin.weeklyStatus(M1, NOW)).toEqual({ lastRun: null, counts: [], emailsOff: [] });
    const { member, store } = setup(tables());
    store.state.people[0].weekly_emails = false;
    expect(await member.weeklyStatus(M1, NOW)).toEqual({ lastRun: null, counts: [], emailsOff: [] });
  });

  it("test sends: at most 5 per admin in 10 minutes; a non-admin is refused", async () => {
    const { admin, member, store } = setup();
    for (let i = 0; i < 5; i++) expect(await admin.weeklyTestSlot()).toBe(true);
    expect(await admin.weeklyTestSlot()).toBe(false);
    for (const r of store.state.form_rate_limits) r.created_at = "2026-12-02T05:19:00.000Z"; // 11 minutes before NOW
    expect(await admin.weeklyTestSlot()).toBe(true);
    expect(await refusal(member.weeklyTestSlot())).toBe("not_allowed");
  });
});

describe("guest stages (spec Guest invites and follow-up, picks 1 and 6)", () => {
  const G1 = "33333333-0000-4000-8000-000000000001";
  const guestRow = {
    id: G1,
    full_name: "Priya Testguest",
    phone: "+91 90000 00101",
    email: "priya.test@example.com",
    visit_date: "2026-12-06",
    heard_from: null,
    consent_at: "2026-12-01T06:00:00.000Z",
    alert_status: "sent" as const,
    created_at: "2026-12-01T06:00:00.000Z",
    invited_by: P1,
    email_opt_in_at: "2026-12-01T06:00:00.000Z",
  };

  it("the list says who invited the guest, the stage, the opt-in and which emails went", async () => {
    const { admin } = setup({
      guest_registrations: [guestRow],
      guest_email_log: [{ id: 1, registration_id: G1, message: "welcome", status: "sent", error_code: null, attempts: 1, updated_at: "2026-12-01T13:00:00.000Z" }],
    });
    expect((await admin.listGuestRegistrations())[0]).toMatchObject({
      invitedBy: { id: P1, name: "Guest Test" },
      stage: "registered",
      cameOn: null,
      emailOptIn: true,
      emailsStopped: false,
      emailsSent: ["welcome"],
    });
  });

  it("an admin marks Came, Came again and Joined with their dates, each audited; a non-admin is refused", async () => {
    const { admin, member, store } = setup({ guest_registrations: [guestRow] });
    await admin.setGuestStage(G1, "came", "2026-12-06");
    expect(store.state.guest_registrations[0]).toMatchObject({ stage: "came", came_on: "2026-12-06" });
    expect(store.state.audit_log.at(-1)).toMatchObject({ actor: FAKE_ADMIN.id, table_name: "guest_registrations", row_id: G1, changed_columns: ["stage", "came_on"] });
    await admin.setGuestStage(G1, "came_again", "2026-12-13");
    await admin.setGuestStage(G1, "joined", "2026-12-20");
    expect(store.state.guest_registrations[0]).toMatchObject({ stage: "joined", came_on: "2026-12-06", came_again_on: "2026-12-13", joined_on: "2026-12-20" });
    expect(await refusal(member.setGuestStage(G1, "came", "2026-12-06"))).toBe("not_allowed");
    expect(await refusal(admin.setGuestStage("33333333-0000-4000-8000-000000000999", "came", "2026-12-06"))).toBe("not_found");
  });
});
