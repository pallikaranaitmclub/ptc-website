/**
 * F13 contract tests: the fake adapter must answer like the real write
 * doors. Every case runs against the fake. When a Postgres is reachable
 * (default 127.0.0.1:54329, user postgres; override with PTC_CONTRACT_PG*
 * variables) the same cases also run as SQL against a fresh database built
 * from supabase/tests/shim.sql and every migration, as the anon role, the
 * way PostgREST calls them. Without Postgres that part is reported skipped.
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { indiaDate } from "../visit-dates";
import { FakeFormsBackend, FakeStore } from "./fake";
import { DoorError, type FormsBackend } from "./types";

const GATE = "test-gate-secret-not-real";
const RUN = Math.random().toString(36).slice(2, 8);

function addDays(ymd: string, days: number): string {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

const today = indiaDate(new Date());

type Value = string | boolean | null;
type Call =
  | { door: "submit_guest_registration"; args: Record<string, Value> }
  | { door: "submit_contact_message"; args: Record<string, Value> }
  | { door: "mark_alert_status"; args: Record<string, Value> }
  | { door: "guest_then_mark"; args: Record<string, Value> };
type Outcome = string; // "ok:uuid", "ok:true", "ok:false" or "PT400 invalid_input visit_date"

function guest(ip: string, over: Record<string, Value> = {}): Call {
  return {
    door: "submit_guest_registration",
    args: {
      p_gate_secret: GATE,
      p_ip_hash: ip,
      p_full_name: "Contract Guest",
      p_phone: "+91 90000 00001",
      p_email: null,
      p_visit_date: addDays(today, 7),
      p_heard_from: null,
      p_consent: true,
      ...over,
    },
  };
}

function contact(ip: string, over: Record<string, Value> = {}): Call {
  return {
    door: "submit_contact_message",
    args: {
      p_gate_secret: GATE,
      p_ip_hash: ip,
      p_full_name: "Contract Asker",
      p_email: "asker@example.com",
      p_phone: null,
      p_message: "When do you meet?",
      p_consent: true,
      ...over,
    },
  };
}

function mark(over: Record<string, Value> = {}): Call {
  return {
    door: "mark_alert_status",
    args: { p_gate_secret: GATE, p_form: "guest_registration", p_id: "00000000-0000-4000-8000-000000000000", p_status: "sent", ...over },
  };
}

const ip = (name: string) => `ip-${RUN}-${name}`;

type Case = { name: string; calls: Call[]; expected: Outcome[] };

const CASES: Case[] = [
  { name: "guest ok", calls: [guest(ip("g1"))], expected: ["ok:uuid"] },
  { name: "guest Tamil and emoji name", calls: [guest(ip("g2"), { p_full_name: "கவியா 🎤" })], expected: ["ok:uuid"] },
  { name: "guest today", calls: [guest(ip("g3"), { p_visit_date: today })], expected: ["ok:uuid"] },
  { name: "guest 366 days ahead", calls: [guest(ip("g4"), { p_visit_date: addDays(today, 366) })], expected: ["ok:uuid"] },
  { name: "guest wrong gate", calls: [guest(ip("g5"), { p_gate_secret: "wrong" })], expected: ["PT403 gate_rejected"] },
  { name: "guest empty gate", calls: [guest(ip("g6"), { p_gate_secret: "" })], expected: ["PT403 gate_rejected"] },
  { name: "gate checked before inputs", calls: [guest(ip("g7"), { p_gate_secret: "wrong", p_full_name: null })], expected: ["PT403 gate_rejected"] },
  { name: "guest missing ip hash", calls: [guest("", {})], expected: ["PT400 invalid_input ip_hash"] },
  { name: "guest blank name", calls: [guest(ip("g8"), { p_full_name: "   " })], expected: ["PT400 invalid_input full_name"] },
  { name: "guest name 100", calls: [guest(ip("g9"), { p_full_name: "a".repeat(100) })], expected: ["ok:uuid"] },
  { name: "guest name 101", calls: [guest(ip("g10"), { p_full_name: "a".repeat(101) })], expected: ["PT400 invalid_input full_name"] },
  { name: "guest emoji name 100", calls: [guest(ip("g11"), { p_full_name: "😀".repeat(100) })], expected: ["ok:uuid"] },
  { name: "guest missing phone", calls: [guest(ip("g12"), { p_phone: null })], expected: ["PT400 invalid_input phone"] },
  { name: "guest bad phone", calls: [guest(ip("g13"), { p_phone: "call me" })], expected: ["PT400 invalid_input phone"] },
  { name: "guest phone 21", calls: [guest(ip("g14"), { p_phone: "+91 90000 00001 00000" })], expected: ["PT400 invalid_input phone"] },
  { name: "guest bad email", calls: [guest(ip("g15"), { p_email: "nope" })], expected: ["PT400 invalid_input email"] },
  { name: "guest long heard_from", calls: [guest(ip("g16"), { p_heard_from: "x".repeat(101) })], expected: ["PT400 invalid_input heard_from"] },
  { name: "guest no date", calls: [guest(ip("g17"), { p_visit_date: null })], expected: ["PT400 invalid_input visit_date"] },
  { name: "guest past date", calls: [guest(ip("g18"), { p_visit_date: addDays(today, -1) })], expected: ["PT400 invalid_input visit_date"] },
  { name: "guest 367 days", calls: [guest(ip("g19"), { p_visit_date: addDays(today, 367) })], expected: ["PT400 invalid_input visit_date"] },
  { name: "guest no consent", calls: [guest(ip("g20"), { p_consent: false })], expected: ["PT400 invalid_input consent"] },
  { name: "guest null consent", calls: [guest(ip("g21"), { p_consent: null })], expected: ["PT400 invalid_input consent"] },
  {
    name: "guest rate limit: 6th in 10 minutes refused",
    calls: Array.from({ length: 6 }, () => guest(ip("rate"))),
    expected: ["ok:uuid", "ok:uuid", "ok:uuid", "ok:uuid", "ok:uuid", "PT429 rate_limited"],
  },
  {
    name: "invalid input does not use up the rate limit",
    calls: [...Array.from({ length: 5 }, () => guest(ip("rate2"), { p_phone: "x" })), guest(ip("rate2"))],
    expected: [...Array(5).fill("PT400 invalid_input phone"), "ok:uuid"],
  },
  { name: "contact ok with email", calls: [contact(ip("c1"))], expected: ["ok:uuid"] },
  { name: "contact ok with phone", calls: [contact(ip("c2"), { p_email: null, p_phone: "+91 90000 00002" })], expected: ["ok:uuid"] },
  { name: "contact neither phone nor email", calls: [contact(ip("c3"), { p_email: null })], expected: ["PT400 invalid_input phone_or_email"] },
  { name: "contact blank both", calls: [contact(ip("c4"), { p_email: " ", p_phone: "" })], expected: ["PT400 invalid_input phone_or_email"] },
  { name: "contact message 1000", calls: [contact(ip("c5"), { p_message: "m".repeat(1000) })], expected: ["ok:uuid"] },
  { name: "contact message 1001", calls: [contact(ip("c6"), { p_message: "m".repeat(1001) })], expected: ["PT400 invalid_input message"] },
  { name: "contact empty message", calls: [contact(ip("c7"), { p_message: "" })], expected: ["PT400 invalid_input message"] },
  { name: "contact bad phone checked before the either-or rule", calls: [contact(ip("c8"), { p_email: null, p_phone: "abc" })], expected: ["PT400 invalid_input phone"] },
  { name: "contact no consent", calls: [contact(ip("c9"), { p_consent: false })], expected: ["PT400 invalid_input consent"] },
  { name: "contact wrong gate", calls: [contact(ip("c10"), { p_gate_secret: "nope" })], expected: ["PT403 gate_rejected"] },
  {
    name: "contact rate limit",
    calls: Array.from({ length: 6 }, () => contact(ip("crate"))),
    expected: ["ok:uuid", "ok:uuid", "ok:uuid", "ok:uuid", "ok:uuid", "PT429 rate_limited"],
  },
  { name: "rate limits are per form", calls: [guest(ip("crate"))], expected: ["ok:uuid"] },
  { name: "mark unknown row", calls: [mark()], expected: ["ok:false"] },
  { name: "mark bad status", calls: [mark({ p_status: "pending" })], expected: ["PT400 invalid_input status"] },
  { name: "mark bad form", calls: [mark({ p_form: "rsvp" })], expected: ["PT400 invalid_input form"] },
  { name: "mark wrong gate", calls: [mark({ p_gate_secret: "nope" })], expected: ["PT403 gate_rejected"] },
  { name: "mark an existing row", calls: [{ door: "guest_then_mark", args: { ip: ip("m1"), status: "failed" } }], expected: ["ok:true"] },
];

// The fake -----------------------------------------------------------------

async function runFake(backend: FormsBackend, call: Call): Promise<Outcome> {
  try {
    switch (call.door) {
      case "submit_guest_registration":
        await backend.submitGuestRegistration(call.args as never);
        return "ok:uuid";
      case "submit_contact_message":
        await backend.submitContactMessage(call.args as never);
        return "ok:uuid";
      case "mark_alert_status":
        return `ok:${await backend.markAlertStatus(call.args as never)}`;
      case "guest_then_mark": {
        const id = await backend.submitGuestRegistration(guest(String(call.args.ip)).args as never);
        const found = await backend.markAlertStatus({
          p_gate_secret: GATE,
          p_form: "guest_registration",
          p_id: id,
          p_status: call.args.status as "failed",
        });
        return `ok:${found}`;
      }
    }
  } catch (error) {
    if (error instanceof DoorError) return [error.code, error.reason, error.detail].filter(Boolean).join(" ");
    throw error;
  }
}

describe("fake adapter follows the door contract (F13)", () => {
  const backend = new FakeFormsBackend({ store: new FakeStore(), gateSecret: GATE });
  for (const c of CASES) {
    it(c.name, async () => {
      const got: Outcome[] = [];
      for (const call of c.calls) got.push(await runFake(backend, call));
      expect(got).toEqual(c.expected);
    });
  }

  it("refuses everything with gate_not_configured when no gate secret is set", async () => {
    const unconfigured = new FakeFormsBackend({ store: new FakeStore(), gateSecret: null });
    expect(await runFake(unconfigured, guest(ip("nc")))).toBe("PT403 gate_not_configured");
    expect(await runFake(unconfigured, mark())).toBe("PT403 gate_not_configured");
  });
});

// The real doors in SQL -------------------------------------------------------

const PG = {
  host: process.env.PTC_CONTRACT_PGHOST ?? "127.0.0.1",
  port: process.env.PTC_CONTRACT_PGPORT ?? "54329",
  user: process.env.PTC_CONTRACT_PGUSER ?? "postgres",
};
const DB = `ptc_forms_contract_${RUN}`;
const pgEnv = { ...process.env, PGHOST: PG.host, PGPORT: PG.port, PGUSER: PG.user };

function pgReachable(): boolean {
  const r = spawnSync("psql", ["-X", "-At", "-d", "postgres", "-c", "select 1"], { env: pgEnv, encoding: "utf8", timeout: 5000 });
  return r.status === 0 && r.stdout.trim() === "1";
}

const reachable = pgReachable();
if (!reachable) {
  console.warn(`[contract] SKIPPED: no Postgres at ${PG.host}:${PG.port}; the SQL half of F13 did not run.`);
}

function psql(db: string, args: string[]): string {
  const r = spawnSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db, ...args], { env: pgEnv, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr}`);
  return `${r.stdout}\n${r.stderr}`;
}

function lit(value: Value, key: string): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return String(value);
  const quoted = `'${value.replace(/'/g, "''")}'`;
  if (key === "p_visit_date") return `${quoted}::date`;
  if (key === "p_id") return `${quoted}::uuid`;
  return quoted;
}

function sqlFor(call: Call, tag: string): string {
  const report = (expr: string) => `raise notice 'RESULT|${tag}|ok:%', ${expr};`;
  let body: string;
  if (call.door === "guest_then_mark") {
    const g = guest(String(call.args.ip)).args;
    const gArgs = Object.entries(g).map(([k, v]) => `${k} => ${lit(v, k)}`).join(", ");
    body = `v_id := public.submit_guest_registration(${gArgs});
      v_found := public.mark_alert_status('${GATE}', 'guest_registration', v_id, ${lit(String(call.args.status), "")});
      ${report("v_found::text")}`;
  } else {
    const args = Object.entries(call.args).map(([k, v]) => `${k} => ${lit(v, k)}`).join(", ");
    const expr = call.door === "mark_alert_status" ? `public.${call.door}(${args})::text` : `case when public.${call.door}(${args}) is not null then 'uuid' end`;
    body = report(expr);
  }
  return `do $$ declare v_id uuid; v_found boolean; st text; msg text; det text; begin
    ${body}
  exception when others then
    get stacked diagnostics st = returned_sqlstate, msg = message_text, det = pg_exception_detail;
    raise notice 'RESULT|${tag}|% % %', st, msg, coalesce(det, '');
  end $$;`;
}

describe.skipIf(!reachable)("fake matches the real doors in SQL (F13)", () => {
  const outcomes = new Map<string, Outcome>();

  beforeAll(() => {
    const repo = process.cwd();
    const tests = join(repo, "supabase/tests");
    const migrations = join(repo, "supabase/migrations");
    psql("postgres", ["-c", `drop database if exists ${DB} with (force)`, "-c", `create database ${DB}`]);
    try {
      psql(DB, ["-1", "-f", join(tests, "shim.sql")]);
      for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
        psql(DB, ["-1", "-c", "set role ptc_migrator", "-c", "set ptc.allow_missing_cron = 'on'", "-f", join(migrations, file)]);
      }
      psql(DB, [
        "-c",
        `insert into private.app_secrets (name, secret_hash) values ('form_gate', encode(sha256(convert_to('${GATE}', 'UTF8')), 'hex'))`,
      ]);
    } catch (error) {
      psql("postgres", ["-c", `drop database if exists ${DB} with (force)`]);
      throw error;
    }
    const run = spawnSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", DB], {
      env: pgEnv,
      input: [
        "set client_min_messages = notice;",
        "set role anon;",
        ...CASES.flatMap((c, i) => c.calls.map((call, j) => sqlFor(call, `sql${i}.${j}`))),
      ].join("\n"),
      encoding: "utf8",
    });
    psql("postgres", ["-c", `drop database if exists ${DB} with (force)`]);
    for (const line of run.stderr.split("\n")) {
      const m = /NOTICE:\s+RESULT\|sql([\d.]+)\|(.*)$/.exec(line);
      if (m) outcomes.set(m[1], m[2].trim());
    }
  }, 120_000);

  CASES.forEach((c, i) => {
    it(c.name, () => {
      const got = c.calls.map((_, j) => outcomes.get(`${i}.${j}`) ?? "missing");
      expect(got).toEqual(c.expected);
    });
  });
});
