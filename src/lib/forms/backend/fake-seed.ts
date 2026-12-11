import { readFileSync } from "node:fs";
import { celebration, meetings } from "@/content/seed";
import { FAKE_ADMIN } from "@/lib/admin/fake-users";
import type { FakeMeetingRow, FakeState } from "./fake";
import { roleBoardSeedState } from "./fake-roles";

/**
 * Rows the fake database starts with (tests and local runs only). It always
 * holds the published celebration meeting from the content seed, so RSVPs
 * work with PTC_BACKEND=fake. PTC_FAKE_SEED_FILE (JSON, same shape as
 * FakeState) adds more rows, for example approved guestbook wishes. The role
 * board's people (fake-roles.ts) are always there, beside any from the file.
 * Its T360 tables (t360_meetings, meeting_roles, t360_sync_runs) are the
 * defaults only: a file with any of them brings its own set, and the
 * defaults are left out, so no two T360 meetings share a date by accident.
 */

export const FAKE_CELEBRATION_ID = "00000000-0000-4000-8000-000000000100";

export function celebrationMeetingRow(): FakeMeetingRow {
  return {
    id: FAKE_CELEBRATION_ID,
    number: celebration.meeting.number,
    title: celebration.title,
    theme: celebration.theme.value,
    starts_at: celebration.startsAt,
    ends_at: celebration.endsAt,
    status: "published",
    kind: "milestone",
    venue_override: null,
    agenda: [],
  };
}

/** The regular meetings in the content seed, published, as rows the read doors return. */
export function seedMeetingRows(): FakeMeetingRow[] {
  return meetings.map((m) => ({
    id: `00000000-0000-4000-8000-${String(m.number).padStart(12, "0")}`,
    number: m.number,
    title: `Meeting #${m.number}`,
    theme: m.theme,
    starts_at: m.startsAt,
    ends_at: m.endsAt,
    status: "published",
    kind: "regular",
    venue_override: null,
    agenda: [],
    recap: null,
  }));
}

export function fakeSeed(file: string | undefined): Partial<FakeState> {
  const extra: Partial<FakeState> = file?.trim() ? (JSON.parse(readFileSync(file.trim(), "utf8")) as Partial<FakeState>) : {};
  const roles = roleBoardSeedState();
  const ownT360 = extra.t360_meetings !== undefined || extra.meeting_roles !== undefined || extra.t360_sync_runs !== undefined;
  return {
    ...extra,
    meetings: [celebrationMeetingRow(), ...seedMeetingRows(), ...(extra.meetings ?? [])],
    people: [...roles.people, ...(extra.people ?? [])],
    t360_meetings: ownT360 ? (extra.t360_meetings ?? []) : roles.t360_meetings,
    meeting_roles: ownT360 ? (extra.meeting_roles ?? []) : roles.meeting_roles,
    t360_sync_runs: ownT360 ? (extra.t360_sync_runs ?? []) : roles.t360_sync_runs,
    // The fake sign-in's admin (src/lib/admin/fake-users.ts) starts as the one admin.
    admin_users: extra.admin_users ?? [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }],
  };
}
