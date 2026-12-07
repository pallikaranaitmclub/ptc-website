import { revalidatePath, updateTag } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import type { AdminContext } from "@/lib/admin/auth";
import { FakeAdminData } from "@/lib/admin/fake-data";
import { FAKE_ADMIN } from "@/lib/admin/fake-users";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { pagesFor } from "@/lib/admin/revalidate";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { FakeFormsBackend, FakeStore } from "@/lib/forms/backend/fake";

/**
 * L3 at unit level: a leader's message saved on the meeting screen, a leader
 * added from there, and an officer's note reach the read doors behind /100,
 * the recap and /excom, refresh those pages, and disappear when the person's
 * "Show this person on the website" switch is turned off. The browser tests
 * (e2e/admin-flows.spec.ts) do the same end to end.
 */

const ctx = vi.hoisted(() => ({ current: { state: "signed_out" } as AdminContext }));
vi.mock("@/lib/admin/auth", () => ({ getAdminContextForAction: async () => ctx.current }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import * as club from "./club";
import * as meetings from "./meetings";
import * as people from "./people";

const LEADER = "1ead0000-0000-4000-8000-000000000001";
const HIDDEN = "1ead0000-0000-4000-8000-000000000002";
const MILESTONE = "1ead0000-0000-4000-8000-000000000010";
const NOW = new Date("2026-12-02T05:30:00.000Z");

function setup() {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }],
    people: [
      { id: LEADER, full_name: "Leader Test", bio: null, photo_path: null, phone: null, email: null, consent_profile: true, consent_photo: false, consent_phone: false, consent_email: false, kind: "guest_of_honour" },
      { id: HIDDEN, full_name: "Hidden Leader Test", bio: null, photo_path: null, phone: null, email: null, consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, kind: "guest_of_honour" },
    ],
    meetings: [
      { id: MILESTONE, number: 100, title: "100th Milestone Meeting", theme: null, starts_at: "2026-12-13T10:15:00.000Z", ends_at: "2026-12-13T12:30:00.000Z", status: "published", kind: "milestone", venue_override: null, agenda: [] },
    ],
  });
  const data = new FakeAdminData(store, FAKE_ADMIN.id, () => NOW);
  ctx.current = { state: "admin", user: { id: FAKE_ADMIN.id, email: FAKE_ADMIN.email }, data };
  const doors = new FakeFormsBackend({ store, gateSecret: "x", now: () => NOW });
  return { store, data, doors };
}

function form(values: Record<string, string | string[]>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) for (const one of [v].flat()) fd.append(k, one);
  return fd;
}

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const m = /^redirect:(.*)$/.exec((e as Error).message);
    if (m) return m[1];
    throw e;
  }
  return "no redirect";
}

const meetingForm = (guests: { person: string; role: string; message: string }[]) =>
  form({
    id: MILESTONE,
    number: "100",
    title: "100th Milestone Meeting",
    date: "2026-12-13",
    start_time: "15:45",
    end_time: "18:00",
    kind: "milestone",
    intent: "publish",
    guest_person: guests.map((g) => g.person),
    guest_role: guests.map((g) => g.role),
    guest_message: guests.map((g) => g.message),
  });

const personForm = (id: string, name: string, on: boolean) =>
  form({ id, full_name: name, kind: "guest_of_honour", ...(on ? { consent_profile: "on" } : {}) });

beforeEach(() => {
  vi.mocked(updateTag).mockClear();
  vi.mocked(revalidatePath).mockClear();
});

describe("L3 leaders' messages", () => {
  it("a message saved on the meeting screen reaches /100 and the recap; a hidden leader's never does; switching the person off removes it", async () => {
    const { doors, data } = setup();
    const to = await redirectOf(
      meetings.saveMeeting(
        IDLE,
        meetingForm([
          { person: LEADER, role: "District Director", message: "Congratulations on 100 meetings!\r\nKeep going." },
          { person: HIDDEN, role: "Program Quality Director", message: "Hidden leader message" },
        ]),
      ),
    );
    expect(to).toBe(`/admin/meetings/${MILESTONE}?saved=published`);
    expect(await data.listMeetingGuests(MILESTONE)).toEqual([
      { personId: LEADER, roleLabel: "District Director", message: "Congratulations on 100 meetings!\nKeep going." },
      { personId: HIDDEN, roleLabel: "Program Quality Director", message: "Hidden leader message" },
    ]);
    const celebration = await doors.publicCelebration();
    expect(celebration?.chief_guests).toEqual([expect.objectContaining({ full_name: "Leader Test", message: "Congratulations on 100 meetings!\nKeep going." })]);
    expect((await doors.publicMeeting(100))?.chief_guests).toEqual(celebration?.chief_guests);
    expect(JSON.stringify(celebration)).not.toContain("Hidden leader message");
    expect(updateTag).toHaveBeenCalledWith(CONTENT_TAGS.meetings);
    expect(revalidatePath).toHaveBeenCalledWith("/100");
    expect(revalidatePath).toHaveBeenCalledWith("/meetings/[number]", "page");

    // "Show this person on the website" off: the message, name and photo are gone from both doors
    await redirectOf(people.savePerson(IDLE, personForm(LEADER, "Leader Test", false)));
    expect((await doors.publicCelebration())?.chief_guests).toEqual([]);
    expect((await doors.publicMeeting(100))?.chief_guests).toEqual([]);
    expect(revalidatePath).toHaveBeenCalledWith("/100");
  });

  it("a message over 1000 characters is explained and nothing is saved", async () => {
    const { data } = setup();
    const result = await meetings.saveMeeting(IDLE, meetingForm([{ person: LEADER, role: "Chief Guest", message: "m".repeat(1001) }]));
    expect(result.status).toBe("error");
    expect(result.fieldErrors.guests).toBe("Chief guest 1: keep the message to 1000 characters or fewer.");
    expect(await data.listMeetingGuests(MILESTONE)).toEqual([]);
  });

  it("a new leader added from the meeting screen is a guest of honour with every switch off, listed as a chief guest without a message", async () => {
    const { doors, data, store } = setup();
    await redirectOf(meetings.saveMeeting(IDLE, meetingForm([{ person: LEADER, role: "District Director", message: "Kept message" }])));
    const to = await redirectOf(meetings.addLeader(IDLE, form({ meeting_id: MILESTONE, full_name: "New Leader Test", role_label: "Club Mentor" })));
    const added = store.state.people.find((p) => p.full_name === "New Leader Test")!;
    expect(added).toMatchObject({ kind: "guest_of_honour", consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false });
    expect(to).toBe(`/admin/meetings/${MILESTONE}?leader=${added.id}#guests`);
    expect(await data.listMeetingGuests(MILESTONE)).toEqual([
      { personId: LEADER, roleLabel: "District Director", message: "Kept message" },
      { personId: added.id, roleLabel: "Club Mentor", message: null },
    ]);
    // not on the website until someone turns their switch on in People
    expect((await doors.publicCelebration())?.chief_guests.map((g) => g.full_name)).toEqual(["Leader Test"]);
    expect(revalidatePath).toHaveBeenCalledWith("/100");
  });

  it("adding a leader explains a missing name or an unknown meeting and saves nothing", async () => {
    const { store } = setup();
    const blank = await meetings.addLeader(IDLE, form({ meeting_id: MILESTONE, full_name: " ", role_label: "" }));
    expect(blank).toMatchObject({ status: "error", message: ADMIN_MESSAGES.checkForm, fieldErrors: { leader_name: "Enter the leader's full name." } });
    const unknown = await meetings.addLeader(IDLE, form({ meeting_id: "1ead0000-0000-4000-8000-000000000099", full_name: "Lost Leader Test", role_label: "" }));
    expect(unknown.status).toBe("error");
    expect(store.state.people.map((p) => p.full_name)).toEqual(["Leader Test", "Hidden Leader Test"]);
  });
});

describe("L3 officer notes", () => {
  it("a note saved on the ExCom form reaches /excom with the officer; switching the person off removes it", async () => {
    const { doors, data } = setup();
    const to = await redirectOf(
      club.saveOfficer(IDLE, form({ term_label: "2026-27", role: "Secretary", person_id: LEADER, sort_order: "", note: "Taught me to listen.\r\nAnd to write." })),
    );
    expect(to).toMatch(/^\/admin\/excom\/[0-9a-f-]{36}\?saved=1$/);
    const [officer] = await data.listOfficers();
    expect(officer.note).toBe("Taught me to listen.\nAnd to write.");
    expect(await doors.publicExcom()).toEqual([expect.objectContaining({ role: "Secretary", full_name: "Leader Test", note: "Taught me to listen.\nAnd to write." })]);
    expect(updateTag).toHaveBeenCalledWith(CONTENT_TAGS.excom);
    expect(revalidatePath).toHaveBeenCalledWith("/excom");

    // the note can be cleared
    await redirectOf(club.saveOfficer(IDLE, form({ id: officer.id, term_label: "2026-27", role: "Secretary", person_id: LEADER, note: "" })));
    expect((await doors.publicExcom())[0].note).toBeNull();
    await redirectOf(club.saveOfficer(IDLE, form({ id: officer.id, term_label: "2026-27", role: "Secretary", person_id: LEADER, note: "Back again." })));

    await redirectOf(people.savePerson(IDLE, personForm(LEADER, "Leader Test", false)));
    expect(await doors.publicExcom()).toEqual([]);
    expect(revalidatePath).toHaveBeenCalledWith("/excom");
  });

  it("a note over 400 characters is explained and nothing is saved", async () => {
    const { data } = setup();
    const result = await club.saveOfficer(IDLE, form({ term_label: "2026-27", role: "Secretary", person_id: LEADER, note: "n".repeat(401) }));
    expect(result.fieldErrors.note).toBe("Keep the note to 400 characters or fewer.");
    expect(await data.listOfficers()).toEqual([]);
  });

  it("an officer save also refreshes the home page, where the President's photo shows (L4)", async () => {
    setup();
    expect(pagesFor(CONTENT_TAGS.excom)).toEqual(expect.arrayContaining(["/", "/excom"]));
    await redirectOf(club.saveOfficer(IDLE, form({ term_label: "2026-27", role: "President", person_id: LEADER })));
    expect(revalidatePath).toHaveBeenCalledWith("/");
  });
});

describe("L3 the new and changed actions refuse without an admin session", () => {
  const cases: [string, () => Promise<unknown>][] = [
    ["addLeader", () => meetings.addLeader(IDLE, form({ meeting_id: MILESTONE, full_name: "Sneaky Leader Test", role_label: "Chief Guest" }))],
    ["saveMeeting with a message", () => meetings.saveMeeting(IDLE, meetingForm([{ person: LEADER, role: "Chief Guest", message: "Sneaky message" }]))],
    ["saveOfficer with a note", () => club.saveOfficer(IDLE, form({ term_label: "2026-27", role: "Secretary", person_id: LEADER, note: "Sneaky note" }))],
  ];
  for (const [name, run] of cases) {
    it(`${name}: signed out and non-admin callers are refused and nothing changes`, async () => {
      const { store } = setup();
      const before = JSON.stringify(store.state);
      ctx.current = { state: "signed_out" };
      expect(await run()).toEqual({ status: "error", message: ADMIN_MESSAGES.signedOut, fieldErrors: {} });
      ctx.current = { state: "not_admin", user: { id: "00000000-0000-4000-8000-000000000009", email: "member@example.com" } };
      expect(await run()).toEqual({ status: "error", message: ADMIN_MESSAGES.notAdmin, fieldErrors: {} });
      expect(JSON.stringify(store.state)).toBe(before);
    });
  }
});
