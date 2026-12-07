/**
 * Contract test for adding admins by email: the fake admin data must answer
 * like public.admin_add_by_email and public.admin_list_admins. Every case runs
 * against the fake. When a Postgres is reachable (default 127.0.0.1:54329,
 * user postgres; override with PTC_CONTRACT_PG* variables) the same cases also
 * run as SQL against a fresh database built from supabase/tests/shim.sql and
 * every migration, as the authenticated role with the caller's JWT claims, the
 * way PostgREST calls them. SQL errors go through the same toAdminError as the
 * real data layer. Without Postgres that half is reported skipped.
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { FakeStore } from "@/lib/forms/backend/fake";
import { FakeAdminData } from "./fake-data";
import { FAKE_ADMIN, FAKE_HELPER, FAKE_MEMBER, FAKE_UNCONFIRMED, FAKE_USERS } from "./fake-users";
import { toAdminError } from "./supabase-data";
import { isAdminError } from "./types";

type Who = typeof FAKE_ADMIN;
type Call = { op: "add"; as: Who; email: string | null } | { op: "list"; as: Who };
type Outcome = string; // "ok", "ok:<json>" or "error:<code> <detail>"

const add = (as: Who, email: string | null): Call => ({ op: "add", as, email });
const list = (as: Who): Call => ({ op: "list", as });

const ONLY_ADMIN = `ok:${JSON.stringify([[FAKE_ADMIN.email, null]])}`;
const BOTH = `ok:${JSON.stringify([
  [FAKE_ADMIN.email, null],
  [FAKE_HELPER.email, FAKE_ADMIN.email],
])}`;
const NO_USER = "error:not_found no_confirmed_user";

const CASES: { name: string; calls: Call[]; expected: Outcome[] }[] = [
  { name: "an admin adds a confirmed login by email, any case and spaces", calls: [add(FAKE_ADMIN, `  ${FAKE_HELPER.email.toUpperCase()} `), list(FAKE_ADMIN)], expected: ["ok", BOTH] },
  { name: "adding an existing admin again changes nothing", calls: [add(FAKE_ADMIN, FAKE_HELPER.email), add(FAKE_ADMIN, FAKE_HELPER.email), list(FAKE_ADMIN)], expected: ["ok", "ok", BOTH] },
  { name: "an unknown email is refused", calls: [add(FAKE_ADMIN, "nobody.test@example.com"), list(FAKE_ADMIN)], expected: [NO_USER, ONLY_ADMIN] },
  { name: "an unconfirmed email gets the same refusal", calls: [add(FAKE_ADMIN, FAKE_UNCONFIRMED.email), list(FAKE_ADMIN)], expected: [NO_USER, ONLY_ADMIN] },
  { name: "an empty email gets the same refusal", calls: [add(FAKE_ADMIN, "")], expected: [NO_USER] },
  { name: "a non-admin cannot add anyone, even themselves", calls: [add(FAKE_MEMBER, FAKE_MEMBER.email), add(FAKE_MEMBER, FAKE_HELPER.email)], expected: ["error:not_allowed", "error:not_allowed"] },
  { name: "a non-admin cannot list admins", calls: [list(FAKE_MEMBER)], expected: ["error:not_allowed"] },
  { name: "a new admin can list and add too", calls: [add(FAKE_ADMIN, FAKE_HELPER.email), list(FAKE_HELPER)], expected: ["ok", BOTH] },
];

function errorOutcome(e: unknown): Outcome {
  if (!isAdminError(e)) throw e;
  return ["error:" + e.code, e.detail].filter(Boolean).join(" ");
}

// The fake -----------------------------------------------------------------

const SEEDED_AT = "2026-12-01T00:00:00.000Z";

async function runFakeCase(calls: Call[]): Promise<Outcome[]> {
  const store = new FakeStore(null, { admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: SEEDED_AT }] });
  const out: Outcome[] = [];
  for (const call of calls) {
    const data = new FakeAdminData(store, call.as.id, () => new Date("2026-12-02T00:00:00.000Z"));
    try {
      if (call.op === "add") {
        await data.addAdminByEmail(call.email ?? "");
        out.push("ok");
      } else {
        out.push(`ok:${JSON.stringify((await data.listAdmins()).map((a) => [a.email, a.addedByEmail]))}`);
      }
    } catch (e) {
      out.push(errorOutcome(e));
    }
  }
  return out;
}

describe("fake admin data follows admin_add_by_email and admin_list_admins", () => {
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
const DB = `ptc_team_contract_${RUN}`;
const pgEnv = { ...process.env, PGHOST: PG.host, PGPORT: PG.port, PGUSER: PG.user };

function pgReachable(): boolean {
  const r = spawnSync("psql", ["-X", "-At", "-d", "postgres", "-c", "select 1"], { env: pgEnv, encoding: "utf8", timeout: 5000 });
  return r.status === 0 && r.stdout.trim() === "1";
}

const reachable = pgReachable();
if (!reachable) {
  console.warn(`[team contract] SKIPPED: no Postgres at ${PG.host}:${PG.port}; the SQL half did not run.`);
}

function psql(db: string, args: string[]): string {
  const r = spawnSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db, ...args], { env: pgEnv, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr}`);
  return `${r.stdout}\n${r.stderr}`;
}

const q = (v: string | null) => (v === null ? "null" : `'${v.replace(/'/g, "''")}'`);

/** One case in its own transaction (rolled back), each call as its caller. */
function caseSql(c: { calls: Call[] }, i: number): string {
  const steps = c.calls.map((call, j) => {
    const tag = `${i}.${j}`;
    const body =
      call.op === "add"
        ? `perform public.admin_add_by_email(${q(call.email)}); raise notice 'RESULT|${tag}|ok';`
        : `select coalesce(jsonb_agg(jsonb_build_array(l.email, l.added_by_email) order by l.added_at, l.user_id), '[]')::text
             into v from public.admin_list_admins() l;
           raise notice 'RESULT|${tag}|ok:%', v;`;
    return `select set_config('request.jwt.claims', '{"sub":"${call.as.id}","role":"authenticated"}', true);
      set local role authenticated;
      do $$ declare v text; st text; msg text; begin
        ${body}
      exception when others then
        get stacked diagnostics st = returned_sqlstate, msg = message_text;
        raise notice 'RESULT|${tag}|ERR|%|%', st, msg;
      end $$;
      reset role;`;
  });
  return ["begin;", ...steps, "rollback;"].join("\n");
}

function seedSql(): string {
  const users = FAKE_USERS.map((u) => `(${q(u.id)}, ${q(u.email)}, ${u.emailConfirmed ? "now() - interval '1 day'" : "null"})`).join(", ");
  return `insert into auth.users (id, email, email_confirmed_at) values ${users};
    insert into public.admin_users (user_id, created_at) values (${q(FAKE_ADMIN.id)}, ${q(SEEDED_AT)});`;
}

function sqlOutcome(raw: string): Outcome {
  const m = /^ERR\|([^|]*)\|(.*)$/.exec(raw);
  // jsonb text has spaces after commas; compare as JSON
  if (!m) return raw.startsWith("ok:") ? `ok:${JSON.stringify(JSON.parse(raw.slice(3)))}` : raw;
  return errorOutcome(toAdminError({ code: m[1], message: m[2] }));
}

describe.skipIf(!reachable)("fake matches the real admin functions in SQL", () => {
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
