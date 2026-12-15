/**
 * Contract test for role booking on the website: the fake member data must
 * answer like member_book_role, member_withdraw_role,
 * member_update_role_details and member_my_roles
 * (supabase/migrations/20261216090000_site_role_booking.sql). Every case runs
 * against the fake. When a Postgres is reachable (default 127.0.0.1:54329,
 * user postgres; override with PTC_CONTRACT_PG* variables) the same cases also
 * run as SQL against a fresh database built from supabase/tests/shim.sql and
 * every migration, as the authenticated role with the caller's JWT claims.
 * SQL errors go through the same toMemberError as the real data layer.
 * Meeting times are relative to the real clock, which both sides use.
 * Invented people and example.com addresses only.
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { FakeStore, type FakeMeetingRow, type FakePersonRow, type FakeRoleSlotRow } from "@/lib/forms/backend/fake";
import { EMPTY_DETAILS, type RoleDetails } from "@/lib/roles/site-booking";
import { FakeMemberData } from "./fake-data";
import { toMemberError } from "./supabase-data";
import { isMemberError, type MyRole } from "./types";

const LOGIN = {
  a: "c0000000-0000-4000-8000-0000000001a1",
  b: "c0000000-0000-4000-8000-0000000001b1",
  none: "c0000000-0000-4000-8000-0000000001d1",
} as const;
type Who = keyof typeof LOGIN;

const person = (id: string, full_name: string, auth_user_id: string): FakePersonRow & { auth_user_id: string } => ({
  id,
  full_name,
  bio: null,
  photo_path: null,
  phone: null,
  email: null,
  consent_profile: true,
  consent_photo: false,
  consent_phone: false,
  consent_email: false,
  kind: "member",
  auth_user_id,
});
const PEOPLE = [person("c1100000-0000-4000-8000-00000000000a", "Nila Booktest", LOGIN.a), person("c1100000-0000-4000-8000-00000000000b", "Other Booktest", LOGIN.b)];
const PA = PEOPLE[0].id;

const HOUR = 3_600_000;
const START = Date.now();
const at = (hours: number) => new Date(START + hours * HOUR).toISOString();
const mid = (n: number) => `c1200000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sid = (n: number) => `c1300000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const meeting = (n: number, hours: number, status: "draft" | "published", role_booking: "t360" | "site"): FakeMeetingRow => ({
  id: mid(n),
  number: n,
  title: `Meeting #${n}`,
  theme: null,
  starts_at: at(hours),
  ends_at: at(hours + 2),
  status,
  kind: "regular",
  venue_override: null,
  agenda: [],
  role_booking,
});
const MEETINGS: FakeMeetingRow[] = [
  meeting(601, 240, "published", "site"),
  meeting(602, 20, "published", "site"),
  meeting(603, -1, "published", "site"),
  meeting(604, 120, "published", "t360"),
  meeting(605, 288, "draft", "site"),
];
const slot = (n: number, m: number, role_name: string, person_id: string | null = null): FakeRoleSlotRow => ({ id: sid(n), meeting_id: mid(m), role_name, person_id, guest_name: null });
const SLOTS: FakeRoleSlotRow[] = [
  slot(1, 601, "Prepared Speaker 3"),
  slot(2, 601, "Timer"),
  slot(3, 601, "Evaluator 1"),
  slot(4, 601, "Table Topics Speaker 1"),
  slot(5, 601, "Table Topics Speaker 2"),
  slot(6, 601, "Grammarian"),
  slot(7, 602, "Timer", PA),
  slot(8, 603, "Ah Counter"),
  slot(9, 603, "Timer", PA),
  slot(10, 604, "Timer"),
  slot(11, 605, "Timer"),
];

type Call =
  | { op: "book" | "withdraw"; as: Who; slot: number }
  | { op: "details"; as: Who; slot: number; details: Partial<RoleDetails> }
  | { op: "mine"; as: Who }
  /** the newest audit row of meeting_role_slots: [actor login, slot number, changed columns] */
  | { op: "audit" };
type Outcome = string;

const book = (as: Who, n: number): Call => ({ op: "book", as, slot: n });
const withdraw = (as: Who, n: number): Call => ({ op: "withdraw", as, slot: n });
const details = (as: Who, n: number, d: Partial<RoleDetails>): Call => ({ op: "details", as, slot: n, details: d });
const mine = (as: Who): Call => ({ op: "mine", as });
const AUDIT: Call = { op: "audit" };
const slotNo = (id: string) => Number(id.slice(-12));
const mineOf = (roles: MyRole[]) => JSON.stringify(roles.map((r) => [r.meetingNumber, r.roleName, slotNo(r.slotId), r.details.speechTitle, r.details.word]));
const auditOf = (actor: string | null, rowId: string | null, cols: string[]) => `ok:${JSON.stringify([actor, rowId === null ? null : slotNo(rowId), [...cols].sort()])}`;

const CASES: { name: string; calls: Call[]; expected: Outcome[] }[] = [
  { name: "an unlinked login cannot book and has no roles", calls: [book("none", 1), mine("none")], expected: ["error:not_linked", "ok:[]"] },
  {
    name: "a member books an open slot; it is in their roles; the audit names them (scenario 1)",
    calls: [book("a", 1), mine("a"), AUDIT],
    expected: ["ok", `ok:${JSON.stringify([[603, "Timer", 9, null, null], [602, "Timer", 7, null, null], [601, "Prepared Speaker 3", 1, null, null]])}`, auditOf(LOGIN.a, sid(1), ["person_id"])],
  },
  {
    name: "one role per meeting; Table Topics Speaker slots apart, one of them at most (scenario 2)",
    calls: [book("a", 2), book("a", 3), book("a", 4), book("a", 5), book("b", 5), book("b", 3)],
    expected: ["ok", "error:already_has_role", "ok", "error:already_has_role", "ok", "ok"],
  },
  { name: "a taken slot is just taken (scenario 3)", calls: [book("a", 1), book("b", 1), book("a", 1)], expected: ["ok", "error:just_taken", "ok"] },
  { name: "within 24 hours of the start a member cannot withdraw (scenario 4)", calls: [withdraw("a", 7)], expected: ["error:withdraw_closed"] },
  {
    name: "a member withdraws their own slot well before; the details go with it",
    calls: [book("a", 1), details("a", 1, { speechTitle: "My Talk" }), withdraw("a", 1), AUDIT, book("b", 1), mine("b")],
    expected: ["ok", "ok", "ok", auditOf(LOGIN.a, sid(1), ["person_id", "speech_title"]), "ok", `ok:${JSON.stringify([[601, "Prepared Speaker 3", 1, null, null]])}`],
  },
  {
    name: "never another member's booking or details (scenario 7)",
    calls: [book("a", 1), withdraw("b", 1), details("b", 1, { speechTitle: "Not mine" }), withdraw("b", 2)],
    expected: ["ok", "error:not_your_role", "error:not_your_role", "error:not_your_role"],
  },
  {
    name: "after the start no member booking, withdraw or edit (scenario 8)",
    calls: [book("a", 8), withdraw("a", 9), details("a", 9, {})],
    expected: ["error:meeting_started", "error:meeting_started", "error:meeting_started"],
  },
  { name: "only published meetings booked on the website", calls: [book("a", 10), book("a", 11)], expected: ["error:slot_not_found", "error:slot_not_found"] },
  {
    name: "details: only the fields of the role's kind, within the limits",
    calls: [
      book("a", 1),
      details("a", 1, { speechTitle: "The Long Road", pathwaysPath: "Presentation Mastery", pathwaysLevel: 3, project: "Persuasive Speaking", minutesMin: 5, minutesMax: 7 }),
      AUDIT,
      details("a", 1, { speechTitle: "The Long Road", word: "Serendipity" }),
      details("a", 1, { pathwaysLevel: 6 }),
      details("a", 1, { minutesMin: 8, minutesMax: 6 }),
      details("a", 1, { speechTitle: "x".repeat(151) }),
      book("b", 6),
      details("b", 6, { word: "Serendipity", idiom: "Break the ice", quote: "Speak to be heard" }),
      details("b", 6, { theme: "Courage" }),
      mine("b"),
    ],
    expected: [
      "ok",
      "ok",
      auditOf(LOGIN.a, sid(1), ["minutes_max", "minutes_min", "pathways_level", "pathways_path", "project", "speech_title"]),
      "error:invalid",
      "error:invalid",
      "error:invalid",
      "error:invalid",
      "ok",
      "ok",
      "error:invalid",
      `ok:${JSON.stringify([[601, "Grammarian", 6, null, "Serendipity"]])}`,
    ],
  },
];

function errorOutcome(e: unknown): Outcome {
  if (!isMemberError(e)) throw e;
  return `error:${e.code}`;
}

const full = (d: Partial<RoleDetails>): RoleDetails => ({ ...EMPTY_DETAILS, ...d });

// The fake -----------------------------------------------------------------

async function runFakeCase(calls: Call[]): Promise<Outcome[]> {
  const store = new FakeStore(null, { people: PEOPLE, meetings: MEETINGS, meeting_role_slots: SLOTS });
  const out: Outcome[] = [];
  for (const call of calls) {
    try {
      if (call.op === "audit") {
        const a = store.state.audit_log.filter((l) => l.table_name === "meeting_role_slots").at(-1);
        out.push(a ? auditOf(a.actor, a.row_id, a.changed_columns) : "ok:none");
        continue;
      }
      const data = new FakeMemberData(store, LOGIN[call.as], () => new Date());
      if (call.op === "mine") out.push(`ok:${mineOf(await data.myRoles())}`);
      else if (call.op === "book") {
        await data.bookRole(sid(call.slot));
        out.push("ok");
      } else if (call.op === "withdraw") {
        await data.withdrawRole(sid(call.slot));
        out.push("ok");
      } else if (call.op === "details") {
        await data.updateRoleDetails(sid(call.slot), full(call.details));
        out.push("ok");
      }
    } catch (e) {
      out.push(errorOutcome(e));
    }
  }
  return out;
}

describe("fake member data follows the role booking functions", () => {
  for (const c of CASES) {
    it(c.name, async () => {
      expect(await runFakeCase(c.calls)).toEqual(c.expected);
    });
  }
});

// The real functions in SQL ----------------------------------------------------

const PG = {
  host: process.env.PTC_CONTRACT_PGHOST ?? "127.0.0.1",
  port: process.env.PTC_CONTRACT_PGPORT ?? "54329",
  user: process.env.PTC_CONTRACT_PGUSER ?? "postgres",
};
const RUN = Math.random().toString(36).slice(2, 8);
const DB = `ptc_booking_contract_${RUN}`;
const pgEnv = { ...process.env, PGHOST: PG.host, PGPORT: PG.port, PGUSER: PG.user };

function pgReachable(): boolean {
  const r = spawnSync("psql", ["-X", "-At", "-d", "postgres", "-c", "select 1"], { env: pgEnv, encoding: "utf8", timeout: 5000 });
  return r.status === 0 && r.stdout.trim() === "1";
}

const reachable = pgReachable();
if (!reachable) {
  console.warn(`[booking contract] SKIPPED: no Postgres at ${PG.host}:${PG.port}; the SQL half did not run.`);
}

function psql(db: string, args: string[]): string {
  const r = spawnSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db, ...args], { env: pgEnv, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr}`);
  return `${r.stdout}\n${r.stderr}`;
}

const q = (v: string | number | null | undefined) => (v === null || v === undefined ? "null" : typeof v === "number" ? String(v) : `'${v.replace(/'/g, "''")}'`);

/** One case in its own transaction (rolled back), each call as its caller. */
function caseSql(c: { calls: Call[] }, i: number): string {
  const steps = c.calls.map((call, j) => {
    const tag = `${i}.${j}`;
    if (call.op === "audit") {
      return `do $$ declare v text; begin
        select coalesce((select jsonb_build_array(actor, row_id, changed_columns)::text from public.audit_log
                          where table_name = 'meeting_role_slots' order by at desc, ctid desc limit 1), 'none') into v;
        raise notice 'RESULT|${tag}|AUDIT|%', v;
      end $$;`;
    }
    let body: string;
    if (call.op === "mine") {
      body = `select coalesce((select jsonb_agg(jsonb_build_array(m.meeting_number, m.role_name, right(m.slot_id::text, 12)::int, m.speech_title, m.word)
                                          order by m.starts_at, m.role_name)::text from public.member_my_roles() m), '[]') into v;
              raise notice 'RESULT|${tag}|ok:%', v;`;
    } else if (call.op === "details") {
      const d = full(call.details);
      body = `perform public.member_update_role_details(${q(sid(call.slot))}, ${q(d.speechTitle)}, ${q(d.pathwaysPath)}, ${q(d.pathwaysLevel)}, ${q(d.project)},
                ${q(d.minutesMin)}, ${q(d.minutesMax)}, ${q(d.word)}, ${q(d.idiom)}, ${q(d.quote)}, ${q(d.theme)});
              raise notice 'RESULT|${tag}|ok';`;
    } else {
      body = `perform public.member_${call.op === "book" ? "book" : "withdraw"}_role(${q(sid(call.slot))});
              raise notice 'RESULT|${tag}|ok';`;
    }
    return `select set_config('request.jwt.claims', '{"sub":"${LOGIN[call.as]}","role":"authenticated"}', true);
      set local role authenticated;
      do $$ declare v text; st text; msg text; begin
        ${body}
      exception when others then
        get stacked diagnostics st = returned_sqlstate, msg = message_text;
        raise notice 'RESULT|${tag}|ERR|%|%', st, msg;
      end $$;
      reset role;
      select set_config('request.jwt.claims', '', true);`;
  });
  return ["begin;", ...steps, "rollback;"].join("\n");
}

function seedSql(): string {
  const users = Object.values(LOGIN).map((id, n) => `(${q(id)}, 'booking${n}@example.com', now())`).join(", ");
  const people = PEOPLE.map((p) => `(${q(p.id)}, ${q(p.full_name)}, true, ${q(p.auth_user_id)})`).join(", ");
  const meetings = MEETINGS.map((m) => `(${q(m.id)}, ${m.number}, ${q(m.title)}, ${q(m.starts_at)}, ${q(m.ends_at)}, ${q(m.status)}, ${q(m.role_booking ?? "t360")})`).join(", ");
  const slots = SLOTS.map((s) => `(${q(s.id)}, ${q(s.meeting_id)}, ${q(s.role_name)}, ${q(s.person_id)})`).join(", ");
  return `insert into auth.users (id, email, email_confirmed_at) values ${users};
    insert into public.people (id, full_name, consent_profile, auth_user_id) values ${people};
    insert into public.meetings (id, number, title, starts_at, ends_at, status, role_booking) values ${meetings};
    insert into public.meeting_role_slots (id, meeting_id, role_name, person_id) values ${slots};
    delete from public.audit_log;`;
}

function sqlOutcome(raw: string): Outcome {
  if (raw.startsWith("AUDIT|")) {
    const v = raw.slice(6);
    if (v === "none") return "ok:none";
    const [actor, rowId, cols] = JSON.parse(v) as [string | null, string | null, string[]];
    return auditOf(actor, rowId, cols);
  }
  const m = /^ERR\|([^|]*)\|(.*)$/.exec(raw);
  if (!m) return raw.startsWith("ok:") ? `ok:${JSON.stringify(JSON.parse(raw.slice(3)))}` : raw;
  return errorOutcome(toMemberError({ code: m[1], message: m[2] }));
}

describe.skipIf(!reachable)("fake matches the real booking functions in SQL", () => {
  const outcomes = new Map<string, string>();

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
      const run = spawnSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", DB], {
        env: pgEnv,
        input: ["set client_min_messages = notice;", ...CASES.map(caseSql)].join("\n"),
        encoding: "utf8",
      });
      for (const line of run.stderr.split("\n")) {
        const m = /NOTICE:\s+RESULT\|([\d.]+)\|(.*)$/.exec(line);
        if (m) outcomes.set(m[1], m[2].trim());
      }
    } finally {
      psql("postgres", ["-c", `drop database if exists ${DB} with (force)`]);
    }
  }, 120_000);

  CASES.forEach((c, i) => {
    it(c.name, () => {
      const got = c.calls.map((_, j) => sqlOutcome(outcomes.get(`${i}.${j}`) ?? "missing"));
      expect(got).toEqual(c.expected);
    });
  });
});
