/**
 * Contract test for adding admins by email and for two-step sign-in: the fake
 * admin data must answer like public.admin_add_by_email, public.admin_list_admins,
 * public.is_admin and the admin_*_second_step functions. Every case runs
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
import { fakeConfirmOwnSecondStep, fakeSecondStepState } from "./fake-second-step";
import { FAKE_ADMIN, FAKE_HELPER, FAKE_MEMBER, FAKE_PROFILE_MEMBER, FAKE_UNCONFIRMED, FAKE_USERS } from "./fake-users";
import { toAdminError } from "./supabase-data";
import { isAdminError } from "./types";

type Who = typeof FAKE_ADMIN;
/** `code`: the caller's session passed the authenticator app code (token aal2, amr totp). */
type Caller = { as: Who; code?: boolean };
type Call =
  | ({ op: "add"; email: string | null } & Caller)
  | ({ op: "list" } & Caller)
  // two-step sign-in
  | ({ op: "isAdmin" | "state" | "confirmOwn" | "require" | "steps" } & Caller)
  | ({ op: "confirm" | "remove"; target: Who } & Caller)
  // what Supabase Auth holds, set directly: an authenticator app of a login, and taking it away
  | { op: "factor"; id: string; of: Who; status: "verified" | "unverified"; createdAt: string }
  | { op: "dropFactor"; id: string };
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

// Two-step sign-in -------------------------------------------------------------

const F1 = "fac00000-0000-4000-8000-000000000001";
const F2 = "fac00000-0000-4000-8000-000000000002";
const F3 = "fac00000-0000-4000-8000-000000000003";
/** After the seeded admin row (SEEDED_AT) and after any row a case adds "now". */
const LATER = "2099-01-01T00:00:00.000Z";
const EARLIER = "2026-11-01T00:00:00.000Z";
const factor = (id: string, of: Who, status: "verified" | "unverified" = "verified", createdAt = LATER): Call => ({ op: "factor", id, of, status, createdAt });
const drop = (id: string): Call => ({ op: "dropFactor", id });
const withCode = (as: Who): Caller => ({ as, code: true });
const isAdmin = (c: Caller): Call => ({ op: "isAdmin", ...c });
const state = (c: Caller): Call => ({ op: "state", ...c });
const confirmOwn = (c: Caller): Call => ({ op: "confirmOwn", ...c });
const confirm = (c: Caller, target: Who): Call => ({ op: "confirm", target, ...c });
const requireAll = (c: Caller): Call => ({ op: "require", ...c });
const remove = (c: Caller, target: Who): Call => ({ op: "remove", target, ...c });
const steps = (c: Caller): Call => ({ op: "steps", ...c });
const pw = (as: Who): Caller => ({ as });

/** listed, required, has_verified_factor, confirmed, aal2, recorded */
const st = (...row: (boolean | null)[]) => `ok:${JSON.stringify(row)}`;
const NOT_LISTED = st(false, null, null, null, null, null);
const YES = "ok:true";
const NO = "ok:false";
/** Two admins with two-step sign-in (the seeded admin and the helper), set up with the switch off. */
const addAs = (c: Caller, email: string): Call => ({ op: "add", email, ...c });
const TWO_CONFIRMED: Call[] = [
  factor(F1, FAKE_ADMIN),
  confirmOwn(withCode(FAKE_ADMIN)),
  addAs(withCode(FAKE_ADMIN), FAKE_HELPER.email),
  factor(F2, FAKE_HELPER),
  confirmOwn(withCode(FAKE_HELPER)),
];
const TWO_OK = ["ok", "ok", "ok", "ok", "ok"];

const SECOND_STEP_CASES: { name: string; calls: Call[]; expected: Outcome[] }[] = [
  {
    name: "an admin without an authenticator app is an admin as before while the switch is off",
    calls: [isAdmin(pw(FAKE_ADMIN)), state(pw(FAKE_ADMIN)), isAdmin(pw(FAKE_MEMBER)), state(pw(FAKE_MEMBER))],
    expected: [YES, st(true, false, false, false, false, false), NO, NOT_LISTED],
  },
  {
    name: "an admin records their own app only in a session that passed its code",
    calls: [factor(F1, FAKE_ADMIN), isAdmin(pw(FAKE_ADMIN)), confirmOwn(pw(FAKE_ADMIN)), state(withCode(FAKE_ADMIN)), confirmOwn(withCode(FAKE_ADMIN)), state(withCode(FAKE_ADMIN))],
    expected: ["ok", NO, "error:not_allowed", st(true, false, true, false, true, false), "ok", st(true, false, true, true, true, true)],
  },
  {
    name: "a password alone does not make an admin with two-step sign-in an admin",
    calls: [factor(F1, FAKE_ADMIN), confirmOwn(withCode(FAKE_ADMIN)), isAdmin(withCode(FAKE_ADMIN)), isAdmin(pw(FAKE_ADMIN)), list(FAKE_ADMIN), add(FAKE_ADMIN, FAKE_HELPER.email), state(pw(FAKE_ADMIN))],
    expected: ["ok", "ok", YES, NO, "error:not_allowed", "error:not_allowed", st(true, false, true, true, false, true)],
  },
  {
    name: "an app that is not finished setting up counts for nothing",
    calls: [factor(F1, FAKE_ADMIN, "unverified"), isAdmin(pw(FAKE_ADMIN)), confirmOwn(withCode(FAKE_ADMIN)), state(pw(FAKE_ADMIN))],
    expected: ["ok", YES, "error:second_step second_step_not_set_up", st(true, false, false, false, false, false)],
  },
  {
    name: "recording one's own app works once",
    calls: [factor(F1, FAKE_ADMIN), confirmOwn(withCode(FAKE_ADMIN)), confirmOwn(withCode(FAKE_ADMIN))],
    expected: ["ok", "ok", "error:second_step second_step_already_recorded"],
  },
  {
    name: "a second app on the same login ends two-step sign-in for it",
    calls: [factor(F1, FAKE_ADMIN), confirmOwn(withCode(FAKE_ADMIN)), factor(F3, FAKE_ADMIN), isAdmin(withCode(FAKE_ADMIN)), state(withCode(FAKE_ADMIN))],
    expected: ["ok", "ok", "ok", NO, st(true, false, true, false, true, true)],
  },
  {
    name: "after the app is taken away the login is not an admin until another admin confirms the new app",
    calls: [
      ...TWO_CONFIRMED,
      drop(F2),
      isAdmin(withCode(FAKE_HELPER)),
      state(pw(FAKE_HELPER)),
      factor(F3, FAKE_HELPER),
      confirmOwn(withCode(FAKE_HELPER)),
      isAdmin(withCode(FAKE_HELPER)),
      state(withCode(FAKE_HELPER)),
      steps(withCode(FAKE_ADMIN)),
      confirm(withCode(FAKE_HELPER), FAKE_HELPER),
      confirm(withCode(FAKE_ADMIN), FAKE_HELPER),
      isAdmin(withCode(FAKE_HELPER)),
      steps(withCode(FAKE_ADMIN)),
    ],
    expected: [
      ...TWO_OK,
      "ok",
      NO,
      st(true, false, false, false, false, true),
      "ok",
      "error:second_step second_step_already_recorded",
      NO,
      st(true, false, true, false, true, true),
      `ok:${JSON.stringify([[FAKE_ADMIN.email, "confirmed", true, LATER.slice(0, 19)], [FAKE_HELPER.email, "waiting", false, LATER.slice(0, 19)]])}`,
      "error:not_allowed",
      "ok",
      YES,
      `ok:${JSON.stringify([[FAKE_ADMIN.email, "confirmed", true, LATER.slice(0, 19)], [FAKE_HELPER.email, "confirmed", true, LATER.slice(0, 19)]])}`,
    ],
  },
  {
    name: "confirming another admin: not oneself, not a login that is not an admin, not without an app, not an app older than the admin row",
    calls: [
      factor(F1, FAKE_ADMIN),
      confirmOwn(withCode(FAKE_ADMIN)),
      confirm(withCode(FAKE_ADMIN), FAKE_ADMIN),
      confirm(withCode(FAKE_ADMIN), FAKE_MEMBER),
      addAs(withCode(FAKE_ADMIN), FAKE_HELPER.email),
      confirm(withCode(FAKE_ADMIN), FAKE_HELPER),
      factor(F2, FAKE_HELPER, "verified", EARLIER),
      confirm(withCode(FAKE_ADMIN), FAKE_HELPER),
      confirm(pw(FAKE_ADMIN), FAKE_HELPER),
      steps(withCode(FAKE_ADMIN)),
    ],
    expected: [
      "ok",
      "ok",
      "error:invalid Another admin confirms your two-step sign-in, not you.",
      "error:not_found admin",
      "ok",
      "error:second_step second_step_not_set_up",
      "ok",
      "error:second_step second_step_older_than_admin",
      "error:not_allowed",
      `ok:${JSON.stringify([[FAKE_ADMIN.email, "confirmed", true, LATER.slice(0, 19)], [FAKE_HELPER.email, "waiting", false, EARLIER.slice(0, 19)]])}`,
    ],
  },
  {
    name: "an admin without two-step sign-in cannot confirm anyone or turn the switch on",
    calls: [add(FAKE_ADMIN, FAKE_HELPER.email), factor(F2, FAKE_HELPER), confirm(pw(FAKE_ADMIN), FAKE_HELPER), requireAll(pw(FAKE_ADMIN)), requireAll(pw(FAKE_MEMBER))],
    expected: ["ok", "ok", "error:not_allowed", "error:not_allowed", "error:not_allowed"],
  },
  {
    name: "the switch needs two admins with two-step sign-in",
    calls: [factor(F1, FAKE_ADMIN), confirmOwn(withCode(FAKE_ADMIN)), requireAll(withCode(FAKE_ADMIN)), state(withCode(FAKE_ADMIN))],
    expected: ["ok", "ok", "error:second_step needs_two_confirmed_admins", st(true, false, true, true, true, true)],
  },
  {
    name: "with the switch on, an admin without an app is not an admin, cannot record their own app, and waits for another admin",
    calls: [
      ...TWO_CONFIRMED,
      requireAll(pw(FAKE_ADMIN)),
      requireAll(withCode(FAKE_ADMIN)),
      requireAll(withCode(FAKE_HELPER)),
      addAs(withCode(FAKE_ADMIN), FAKE_PROFILE_MEMBER.email),
      isAdmin(pw(FAKE_PROFILE_MEMBER)),
      state(pw(FAKE_PROFILE_MEMBER)),
      factor(F3, FAKE_PROFILE_MEMBER),
      confirmOwn(withCode(FAKE_PROFILE_MEMBER)),
      state(withCode(FAKE_PROFILE_MEMBER)),
      isAdmin(withCode(FAKE_PROFILE_MEMBER)),
      confirm(withCode(FAKE_HELPER), FAKE_PROFILE_MEMBER),
      isAdmin(withCode(FAKE_PROFILE_MEMBER)),
      isAdmin(pw(FAKE_PROFILE_MEMBER)),
    ],
    expected: [
      ...TWO_OK,
      "error:not_allowed",
      "ok",
      "ok",
      "ok",
      NO,
      st(true, true, false, false, false, false),
      "ok",
      "error:second_step second_step_required",
      st(true, true, true, false, true, false),
      NO,
      "ok",
      YES,
      NO,
    ],
  },
  {
    name: "with the switch on, the last admin with two-step sign-in cannot be removed",
    calls: [
      ...TWO_CONFIRMED,
      requireAll(withCode(FAKE_ADMIN)),
      addAs(withCode(FAKE_ADMIN), FAKE_PROFILE_MEMBER.email),
      remove(withCode(FAKE_ADMIN), FAKE_HELPER),
      remove(withCode(FAKE_ADMIN), FAKE_ADMIN),
      isAdmin(withCode(FAKE_ADMIN)),
    ],
    expected: [...TWO_OK, "ok", "ok", "ok", "error:last_admin confirmed", YES],
  },
  {
    name: "with the switch off, an admin with two-step sign-in can be removed while another admin remains",
    calls: [...TWO_CONFIRMED, remove(withCode(FAKE_HELPER), FAKE_ADMIN), isAdmin(withCode(FAKE_ADMIN)), isAdmin(withCode(FAKE_HELPER))],
    expected: [...TWO_OK, "ok", NO, YES],
  },
];
CASES.push(...SECOND_STEP_CASES);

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
    if (call.op === "factor") {
      store.state.mfa_factors.push({ id: call.id, user_id: call.of.id, status: call.status, factor_type: "totp", created_at: call.createdAt, secret: "" });
      out.push("ok");
      continue;
    }
    if (call.op === "dropFactor") {
      store.state.mfa_factors = store.state.mfa_factors.filter((f) => f.id !== call.id);
      out.push("ok");
      continue;
    }
    const now = () => new Date("2026-12-02T00:00:00.000Z");
    const data = new FakeAdminData(store, call.as.id, now, undefined, call.code === true);
    try {
      if (call.op === "add") {
        await data.addAdminByEmail(call.email ?? "");
        out.push("ok");
      } else if (call.op === "list") {
        out.push(`ok:${JSON.stringify((await data.listAdmins()).map((a) => [a.email, a.addedByEmail]))}`);
      } else if (call.op === "steps") {
        out.push(`ok:${JSON.stringify((await data.listAdmins()).map((a) => [a.email, a.secondStep, a.secondStepConfirmedAt !== null, a.secondStepSetUpAt?.slice(0, 19) ?? null]))}`);
      } else if (call.op === "isAdmin") {
        out.push(`ok:${await data.isAdmin()}`);
      } else if (call.op === "state") {
        const s = fakeSecondStepState(store.state, call.as.id, call.code === true);
        out.push(`ok:${JSON.stringify(s.listed ? [true, s.required, s.hasVerifiedFactor, s.confirmed, s.aal2, s.recorded] : [false, null, null, null, null, null])}`);
      } else if (call.op === "confirmOwn") {
        fakeConfirmOwnSecondStep(store, call.as.id, call.code === true, now());
        out.push("ok");
      } else if (call.op === "confirm") {
        await data.confirmSecondStep(call.target.id);
        out.push("ok");
      } else if (call.op === "require") {
        await data.requireSecondStep();
        out.push("ok");
      } else if (call.op === "remove") {
        await data.removeAdmin(call.target.id);
        out.push("ok");
      }
    } catch (e) {
      out.push(errorOutcome(e));
    }
  }
  return out;
}

describe("fake admin data follows admin_add_by_email, admin_list_admins and the two-step sign-in functions", () => {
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
    // What Supabase Auth would have written, as the database owner.
    if (call.op === "factor") {
      return `insert into auth.mfa_factors (id, user_id, status, factor_type, created_at)
        values (${q(call.id)}, ${q(call.of.id)}, ${q(call.status)}, 'totp', ${q(call.createdAt)});
        do $$ begin raise notice 'RESULT|${tag}|ok'; end $$;`;
    }
    if (call.op === "dropFactor") {
      return `delete from auth.mfa_factors where id = ${q(call.id)};
        do $$ begin raise notice 'RESULT|${tag}|ok'; end $$;`;
    }
    const ok = `raise notice 'RESULT|${tag}|ok';`;
    const body =
      call.op === "add"
        ? `perform public.admin_add_by_email(${q(call.email)}); ${ok}`
        : call.op === "list"
          ? `select coalesce(jsonb_agg(jsonb_build_array(l.email, l.added_by_email) order by l.added_at, l.user_id), '[]')::text
               into v from public.admin_list_admins() l;
             raise notice 'RESULT|${tag}|ok:%', v;`
          : call.op === "steps"
            ? `select coalesce(jsonb_agg(jsonb_build_array(l.email, l.second_step, l.second_step_confirmed_at is not null,
                   to_char(l.second_step_set_up_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS')) order by l.added_at, l.user_id), '[]')::text
                 into v from public.admin_list_admins() l;
               raise notice 'RESULT|${tag}|ok:%', v;`
            : call.op === "isAdmin"
              ? `select public.is_admin()::text into v; raise notice 'RESULT|${tag}|ok:%', v;`
              : call.op === "state"
                ? `select jsonb_build_array(s.listed, s.required, s.has_verified_factor, s.confirmed, s.aal2, s.recorded)::text
                     into v from public.admin_second_step_state() s;
                   raise notice 'RESULT|${tag}|ok:%', v;`
                : call.op === "confirmOwn"
                  ? `perform public.admin_confirm_own_second_step(); ${ok}`
                  : call.op === "confirm"
                    ? `perform public.admin_confirm_second_step(${q(call.target.id)}); ${ok}`
                    : call.op === "require"
                      ? `perform public.admin_require_second_step(); ${ok}`
                      : call.op !== "remove"
                        ? ""
                        : // the data layer's delete: no row removed reads as "not found" (PGRST116)
                          `delete from public.admin_users where user_id = ${q(call.target.id)};
                         get diagnostics n = row_count;
                         if n = 0 then raise notice 'RESULT|${tag}|ERR|PGRST116||'; else ${ok} end if;`;
    const claims = call.code
      ? `{"sub":"${call.as.id}","role":"authenticated","aal":"aal2","amr":[{"method":"password","timestamp":1},{"method":"totp","timestamp":2}]}`
      : `{"sub":"${call.as.id}","role":"authenticated","aal":"aal1","amr":[{"method":"password","timestamp":1}]}`;
    return `select set_config('request.jwt.claims', '${claims}', true);
      set local role authenticated;
      do $$ declare v text; st text; msg text; det text; n bigint; begin
        ${body}
      exception when others then
        get stacked diagnostics st = returned_sqlstate, msg = message_text, det = pg_exception_detail;
        raise notice 'RESULT|${tag}|ERR|%|%|%', st, msg, coalesce(det, '');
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
  const m = /^ERR\|([^|]*)\|([^|]*)\|?(.*)$/.exec(raw);
  // jsonb text has spaces after commas; compare as JSON
  if (!m) return raw.startsWith("ok:") ? `ok:${JSON.stringify(JSON.parse(raw.slice(3)))}` : raw;
  return errorOutcome(toAdminError({ code: m[1], message: m[2], details: m[3] || undefined }));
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
