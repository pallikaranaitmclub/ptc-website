/**
 * Contract test for recaps and history: the fake functions
 * (src/lib/recap/fake.ts) must give what public_meeting_recap,
 * member_meeting_recap and member_my_history give
 * (supabase/migrations/20261224090000_recap_history.sql), read through the
 * same parser. Every case runs against the fake. When a Postgres is
 * reachable (default 127.0.0.1:54329, user postgres; override with
 * PTC_CONTRACT_PG* variables) the same data is also seeded into a fresh
 * database built from supabase/tests/shim.sql and every migration, and the
 * doors are called as anon, as an admin and as the member.
 * Invented people and example.com addresses only.
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { FakeStore, type FakeMeetingRoleRow, type FakeMeetingRow, type FakePersonRow, type FakeRoleSlotRow } from "@/lib/forms/backend/fake";
import { indiaDate } from "@/lib/forms/visit-dates";
import { fakeMeetingRecap, fakePersonHistory, fakePublicMeetingRecap, fakeRoleReport } from "./fake";
import { historyFromJson, recapFromJson } from "./parse";
import { roleReportFromJson } from "./role-report";

const LOGIN = { member: "c7000000-0000-4000-8000-0000000001a1", admin: "c7000000-0000-4000-8000-0000000001b1" } as const;
const pid = (n: number) => `c7100000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const mid = (n: number) => `c7200000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sid = (n: number) => `c7300000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const person = (n: number, full_name: string, consent_profile: boolean, auth_user_id: string | null = null): FakePersonRow => ({
  id: pid(n), full_name, bio: null, photo_path: null, phone: null, email: null,
  consent_profile, consent_photo: false, consent_phone: false, consent_email: false, kind: "member", auth_user_id,
});
const PEOPLE = [person(1, "Asha Recaptest", true, LOGIN.member), person(2, "Bala Recaptest", true), person(3, "Chitra Hiddentest", false)];

const NOW = new Date();
const TODAY = indiaDate(NOW);
const addDays = (ymd: string, d: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
/** 10:00 AM India time on the India date `days` from today. */
const at = (days: number, hours = 0) => new Date(Date.parse(`${addDays(TODAY, days)}T04:30:00Z`) + hours * 3_600_000).toISOString();

const meeting = (n: number, days: number, role_booking: "t360" | "site", status: "draft" | "published" = "published"): FakeMeetingRow => ({
  id: mid(n), number: n, title: `Meeting #${n}`, theme: n === 701 ? "Courage" : null, starts_at: at(days), ends_at: at(days, 2),
  status, kind: "regular", venue_override: null, agenda: [], role_booking,
});
const MEETINGS = [meeting(701, -3, "site"), meeting(702, -10, "t360"), meeting(703, 5, "site"), meeting(704, -4, "site", "draft")];

const slot = (n: number, m: number, role_name: string, person_id: string | null, extra: Partial<FakeRoleSlotRow> = {}): FakeRoleSlotRow => ({
  id: sid(n), meeting_id: mid(m), role_name, person_id, guest_name: null, ...extra,
});
const SLOTS: FakeRoleSlotRow[] = [
  slot(1, 701, "Toastmaster of the Day", pid(2)),
  slot(2, 701, "Prepared Speaker 1", pid(1), { speech_title: "My Long Road", pathways_path: "Dynamic Leadership", pathways_level: 2, project: "Understanding Your Style" }),
  slot(3, 701, "Prepared Speaker 2", pid(3), { speech_title: "Quiet Voices", pathways_path: "dynamic leadership", pathways_level: 3 }),
  slot(4, 701, "Evaluator 1", null, { guest_name: "Nila Visitortest" }),
  slot(5, 701, "Grammarian", pid(2), { word: "Serendipity" }),
  slot(6, 701, "Timer", null),
  slot(7, 703, "Prepared Speaker 1", pid(1), { speech_title: "Future Talk" }),
  slot(8, 704, "Prepared Speaker 1", pid(1), { speech_title: "Draft Talk" }),
];
const T360 = [
  { t360_meeting_id: "c7400000-0000-4000-8000-000000000702", meeting_date: addDays(TODAY, -10), t360_number: 702, start_time: null, end_time: null, agenda_url: null },
  { t360_meeting_id: "c7400000-0000-4000-8000-000000000690", meeting_date: addDays(TODAY, -20), t360_number: 690, start_time: null, end_time: null, agenda_url: null },
];
const role = (n: number, t: string, role_name: string, status: "open" | "booked", t360_name: string | null, person_id: string | null) => ({
  id: `c7500000-0000-4000-8000-${String(n).padStart(12, "0")}`, t360_role_id: `c7510000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  t360_meeting_id: t, role_name, classification: null, status, t360_name, person_id,
});
const ROLES: FakeMeetingRoleRow[] = [
  role(1, T360[0].t360_meeting_id, "Timer", "booked", "Asha Recaptest", pid(1)),
  role(2, T360[0].t360_meeting_id, "Evaluator 1", "booked", "Kavya Unlinkedtest", null),
  role(3, T360[0].t360_meeting_id, "Ah-Counter", "open", null, null),
  role(4, T360[1].t360_meeting_id, "Toastmaster of the Day", "booked", "Asha Recaptest", pid(1)),
  { ...role(5, T360[0].t360_meeting_id, "Prepared Speaker 1", "booked", "Bala Recaptest", pid(2)), speech_title: "An Old Talk", pathways_path: "Dynamic Leadership", pathways_level: 2, project: "Vocal Variety" },
  { ...role(6, T360[1].t360_meeting_id, "Prepared Speaker 2", "booked", "Asha Recaptest", pid(1)), speech_title: "An Older Talk", pathways_path: "Dynamic Leadership", pathways_level: 1, project: null },
];
const WINNERS = [
  { id: "c7600000-0000-4000-8000-000000000001", meeting_id: mid(701), category: "best_speaker" as const, candidate_name: "Asha Recaptest", person_id: pid(1) },
  { id: "c7600000-0000-4000-8000-000000000002", meeting_id: mid(701), category: "best_evaluator" as const, candidate_name: "Nila Visitortest", person_id: null },
  { id: "c7600000-0000-4000-8000-000000000003", meeting_id: mid(701), category: "best_table_topics" as const, candidate_name: "Chitra Hiddentest", person_id: pid(3) },
];
const ATTENDANCE = [
  { id: "c7700000-0000-4000-8000-000000000001", meeting_id: mid(701), person_id: pid(1), checked_in_at: at(-3, -0.1), how: "self" as const },
  { id: "c7700000-0000-4000-8000-000000000002", meeting_id: mid(701), person_id: pid(2), checked_in_at: at(-3, -0.05), how: "host" as const },
];
const AWARDS = [
  { id: "c7800000-0000-4000-8000-000000000001", person_id: pid(1), meeting_id: mid(701), category: "meeting_award" as const, title: "Best Speaker", awarded_on: addDays(TODAY, -3), published: true },
  { id: "c7800000-0000-4000-8000-000000000002", person_id: pid(1), meeting_id: null, category: "pathways" as const, title: "Level 2", awarded_on: addDays(TODAY, -1), published: false },
];

function fakeStore(): FakeStore {
  return new FakeStore(null, {
    people: PEOPLE, meetings: MEETINGS, meeting_role_slots: SLOTS, t360_meetings: T360, meeting_roles: ROLES,
    vote_winners: WINNERS, meeting_attendance: ATTENDANCE, awards: AWARDS,
  });
}

type Results = { public701: unknown; public702: unknown; public703: unknown; public704: unknown; full701: unknown; full702: unknown; history: unknown; roleReport: unknown };

function fakeResults(): Results {
  const s = fakeStore().state;
  const m = (n: number) => s.meetings.find((x) => x.number === n)!;
  return {
    public701: recapFromJson(fakePublicMeetingRecap(s, 701, NOW)),
    public702: recapFromJson(fakePublicMeetingRecap(s, 702, NOW)),
    public703: recapFromJson(fakePublicMeetingRecap(s, 703, NOW)),
    public704: recapFromJson(fakePublicMeetingRecap(s, 704, NOW)),
    full701: recapFromJson(fakeMeetingRecap(s, m(701), true, NOW)),
    full702: recapFromJson(fakeMeetingRecap(s, m(702), true, NOW)),
    history: historyFromJson(fakePersonHistory(s, pid(1), NOW)),
    roleReport: roleReportFromJson(fakeRoleReport(s, NOW)),
  };
}

describe("fake recaps and history", () => {
  const r = fakeResults();
  it("the public recap names only consenting people and calls guests Guest", () => {
    const text = JSON.stringify(r.public701);
    expect(text).toContain("Asha Recaptest");
    expect(text).not.toMatch(/Chitra|Nila|Kavya/);
    expect(r.public701).toMatchObject({ number: 701, theme: "Courage", word: "Serendipity", attendance: { members: 2, guests: 0 } });
  });
  it("no recap for upcoming or draft meetings", () => {
    expect(r.public703).toBeNull();
    expect(r.public704).toBeNull();
  });
  it("the T360 meeting hides the unlinked T360 name", () => {
    expect(JSON.stringify(r.public702)).not.toContain("Kavya");
    expect(JSON.stringify(r.full702)).toContain("Kavya Unlinkedtest");
  });
  it("history leaves out upcoming and draft meetings", () => {
    const text = JSON.stringify(r.history);
    expect(text).not.toMatch(/Future Talk|Draft Talk/);
    expect((r.history as { roles: unknown[] }).roles).toHaveLength(4);
  });
  it("an imported T360 speech shows its title in the recap and its details in history", () => {
    expect(JSON.stringify(r.public702)).toContain("An Old Talk");
    expect(JSON.stringify(r.public702)).not.toContain("Vocal Variety");
    expect(JSON.stringify(r.full702)).toContain("Vocal Variety");
    expect(JSON.stringify(r.history)).toMatch(/An Older Talk/);
  });
  it("the role report counts the same roles and lists the unlinked T360 name", () => {
    expect(r.roleReport).toMatchObject({
      members: [{ name: "Asha Recaptest", three: 4, six: 4 }, { name: "Bala Recaptest", three: 3 }, { name: "Chitra Hiddentest", three: 1 }],
      coverage: { three: { withRoles: 2, total: 2 }, six: { withRoles: 2, total: 2 } },
      unlinked: [{ name: "Kavya Unlinkedtest", three: 1, six: 1 }],
    });
  });
});

// The real functions in SQL ----------------------------------------------------

const PG = {
  host: process.env.PTC_CONTRACT_PGHOST ?? "127.0.0.1",
  port: process.env.PTC_CONTRACT_PGPORT ?? "54329",
  user: process.env.PTC_CONTRACT_PGUSER ?? "postgres",
};
const DB = `ptc_recap_contract_${Math.random().toString(36).slice(2, 8)}`;
const pgEnv = { ...process.env, PGHOST: PG.host, PGPORT: PG.port, PGUSER: PG.user };

function pgReachable(): boolean {
  const r = spawnSync("psql", ["-X", "-At", "-d", "postgres", "-c", "select 1"], { env: pgEnv, encoding: "utf8", timeout: 5000 });
  return r.status === 0 && r.stdout.trim() === "1";
}
const reachable = pgReachable();
if (!reachable) console.warn(`[recap contract] SKIPPED: no Postgres at ${PG.host}:${PG.port}; the SQL half did not run.`);

function psql(db: string, args: string[]): string {
  const r = spawnSync("psql", ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", db, ...args], { env: pgEnv, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr}`);
  return r.stdout;
}

const q = (v: string | number | boolean | null | undefined) =>
  v === null || v === undefined ? "null" : typeof v === "number" || typeof v === "boolean" ? String(v) : `'${v.replace(/'/g, "''")}'`;
const values = <T>(rows: T[], f: (r: T) => (string | number | boolean | null | undefined)[]) => rows.map((r) => `(${f(r).map(q).join(", ")})`).join(", ");

function seedSql(): string {
  return `insert into auth.users (id, email, email_confirmed_at) values (${q(LOGIN.member)}, 'recap0@example.com', now()), (${q(LOGIN.admin)}, 'recap1@example.com', now());
    insert into public.admin_users (user_id) values (${q(LOGIN.admin)});
    insert into public.people (id, full_name, consent_profile, auth_user_id) values ${values(PEOPLE, (p) => [p.id, p.full_name, p.consent_profile, p.auth_user_id])};
    insert into public.meetings (id, number, title, theme, starts_at, ends_at, status, role_booking) values ${values(MEETINGS, (m) => [m.id, m.number, m.title, m.theme, m.starts_at, m.ends_at, m.status, m.role_booking])};
    insert into public.meeting_role_slots (id, meeting_id, role_name, person_id, guest_name, speech_title, pathways_path, pathways_level, project, word) values
      ${values(SLOTS, (s) => [s.id, s.meeting_id, s.role_name, s.person_id, s.guest_name, s.speech_title, s.pathways_path, s.pathways_level, s.project, s.word])};
    insert into public.t360_meetings (t360_meeting_id, meeting_date, t360_number) values ${values(T360, (t) => [t.t360_meeting_id, t.meeting_date, t.t360_number])};
    insert into public.meeting_roles (id, t360_role_id, t360_meeting_id, role_name, status, t360_name, person_id, speech_title, pathways_path, pathways_level, project) values
      ${values(ROLES, (r) => [r.id, r.t360_role_id, r.t360_meeting_id, r.role_name, r.status, r.t360_name, r.person_id, r.speech_title, r.pathways_path, r.pathways_level, r.project])};
    insert into public.vote_winners (id, meeting_id, category, candidate_name, person_id) values ${values(WINNERS, (w) => [w.id, w.meeting_id, w.category, w.candidate_name, w.person_id])};
    insert into public.meeting_attendance (id, meeting_id, person_id, checked_in_at, how) values ${values(ATTENDANCE, (a) => [a.id, a.meeting_id, a.person_id, a.checked_in_at, a.how])};
    insert into public.awards (id, person_id, meeting_id, category, title, awarded_on, published) values ${values(AWARDS, (a) => [a.id, a.person_id, a.meeting_id, a.category, a.title, a.awarded_on, a.published])};`;
}

const as = (login: string | null, select: string) =>
  login === null
    ? `begin; select set_config('request.jwt.claims', '{"role":"anon"}', true); set local role anon; select coalesce((${select})::text, 'null'); rollback;`
    : `begin; select set_config('request.jwt.claims', '{"sub":"${login}","role":"authenticated"}', true); set local role authenticated; select coalesce((${select})::text, 'null'); rollback;`;

describe.skipIf(!reachable)("fake matches the real recap and history functions in SQL", () => {
  let sql: Results;
  beforeAll(() => {
    const repo = process.cwd();
    const migrations = join(repo, "supabase/migrations");
    psql("postgres", ["-c", `drop database if exists ${DB} with (force)`, "-c", `create database ${DB}`]);
    try {
      psql(DB, ["-1", "-f", join(repo, "supabase/tests/shim.sql")]);
      for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
        psql(DB, ["-1", "-c", "set role ptc_migrator", "-c", "set ptc.allow_missing_cron = 'on'", "-f", join(migrations, file)]);
      }
      psql(DB, ["-1", "-c", seedSql()]);
      const get = (login: string | null, select: string) => JSON.parse(psql(DB, ["-c", as(login, select)]).trim().split("\n").filter(Boolean).at(-1)!);
      sql = {
        public701: recapFromJson(get(null, "public.public_meeting_recap(701)")),
        public702: recapFromJson(get(null, "public.public_meeting_recap(702)")),
        public703: recapFromJson(get(null, "public.public_meeting_recap(703)")),
        public704: recapFromJson(get(null, "public.public_meeting_recap(704)")),
        full701: recapFromJson(get(LOGIN.admin, "public.member_meeting_recap(701)")),
        full702: recapFromJson(get(LOGIN.admin, "public.member_meeting_recap(702)")),
        history: historyFromJson(get(LOGIN.member, "public.member_my_history()")),
        roleReport: roleReportFromJson(get(LOGIN.admin, "public.admin_role_report()")),
      };
    } finally {
      psql("postgres", ["-c", `drop database if exists ${DB} with (force)`]);
    }
  }, 120_000);

  const fake = fakeResults();
  for (const key of ["public701", "public702", "public703", "public704", "full701", "full702", "history", "roleReport"] as const) {
    it(key, () => {
      expect(fake[key]).toEqual(sql[key]);
    });
  }
});
