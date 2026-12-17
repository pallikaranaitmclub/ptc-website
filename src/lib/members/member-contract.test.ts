/**
 * Contract test for My profile: the fake member data must answer like
 * public.member_my_profile and public.member_update_profile. Every case runs
 * against the fake. When a Postgres is reachable (default 127.0.0.1:54329,
 * user postgres; override with PTC_CONTRACT_PG* variables) the same cases also
 * run as SQL against a fresh database built from supabase/tests/shim.sql and
 * every migration, as the authenticated role with the caller's JWT claims, the
 * way PostgREST calls them. SQL errors go through the same toMemberError as the
 * real data layer. Without Postgres that half is reported skipped.
 * Invented people and example.com addresses only.
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { FakeStore, type FakePersonRow } from "@/lib/forms/backend/fake";
import { FakeMemberData } from "./fake-data";
import { toMemberError } from "./supabase-data";
import { isMemberError, type MemberProfile, type MemberProfileInput } from "./types";

const LOGIN = {
  a: "c0000000-0000-4000-8000-0000000000a1",
  b: "c0000000-0000-4000-8000-0000000000b1",
  photo: "c0000000-0000-4000-8000-0000000000c1",
  none: "c0000000-0000-4000-8000-0000000000d1",
} as const;
type Who = keyof typeof LOGIN;

const PEOPLE: (FakePersonRow & { auth_user_id: string })[] = [
  { id: "c1000000-0000-4000-8000-00000000000a", full_name: "Nila Contracttest", bio: "Bio A", photo_path: null, phone: "+91 90000 00091", email: "nila.contract@example.com", consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, kind: "member", auth_user_id: LOGIN.a },
  { id: "c1000000-0000-4000-8000-00000000000b", full_name: "Other Contracttest", bio: null, photo_path: null, phone: null, email: null, consent_profile: true, consent_photo: false, consent_phone: true, consent_email: false, kind: "alumni", auth_user_id: LOGIN.b },
  { id: "c1000000-0000-4000-8000-00000000000c", full_name: "Photo Contracttest", bio: null, photo_path: "public-media/people/photo-contract.png", phone: null, email: null, consent_profile: true, consent_photo: true, consent_phone: false, consent_email: false, kind: "member", auth_user_id: LOGIN.photo },
];
const PHOTO_FILE = "people/photo-contract.png";

type Call =
  | { op: "read"; as: Who }
  | { op: "save"; as: Who; input: MemberProfileInput }
  /** the newest audit row of people: [actor login, row id, changed columns] */
  | { op: "audit" }
  /** the photo file is put in public-media (as the owner) */
  | { op: "file" }
  /** member_weekly_emails / member_set_weekly_emails (20261219090000_weekly_emails.sql) */
  | { op: "weekly"; as: Who }
  | { op: "setWeekly"; as: Who; on: boolean }
  // member_invite_code (20261220090000_guest_invites.sql): "code" for 16 hex characters, else what came back
  | { op: "invite"; as: Who };
type Outcome = string;

const save = (as: Who, over: Partial<MemberProfileInput> = {}): Call => ({
  op: "save",
  as,
  input: { bio: "New bio", consentProfile: true, consentPhoto: false, consentPhone: false, consentEmail: true, ...over },
});
const read = (as: Who): Call => ({ op: "read", as });
const profileOf = (p: MemberProfile | null) => (p ? JSON.stringify([p.id, p.fullName, p.bio, p.phone, p.email, p.consentProfile, p.consentPhoto, p.consentPhone, p.consentEmail, p.hasPhoto]) : "null");
const A = PEOPLE[0];

const CASES: { name: string; calls: Call[]; expected: Outcome[] }[] = [
  { name: "an unlinked login reads no profile and cannot save", calls: [read("none"), save("none"), { op: "audit" }], expected: ["ok:null", "error:not_linked", "ok:none"] },
  {
    name: "a member reads their own row with has_photo",
    calls: [read("a"), read("photo")],
    expected: [
      `ok:${JSON.stringify([A.id, A.full_name, "Bio A", A.phone, A.email, false, false, false, false, false])}`,
      `ok:${JSON.stringify([PEOPLE[2].id, PEOPLE[2].full_name, null, null, null, true, true, false, false, true])}`,
    ],
  },
  {
    name: "a save changes the bio (trimmed) and switches of the member's own row and is audited with the member as actor",
    calls: [save("a", { bio: "  Trimmed bio \n" }), read("a"), { op: "audit" }, read("b")],
    expected: [
      "ok",
      `ok:${JSON.stringify([A.id, A.full_name, "Trimmed bio", A.phone, A.email, true, false, false, true, false])}`,
      `ok:${JSON.stringify([LOGIN.a, A.id, ["bio", "consent_profile", "consent_email"]])}`,
      `ok:${JSON.stringify([PEOPLE[1].id, PEOPLE[1].full_name, null, null, null, true, false, true, false, false])}`,
    ],
  },
  { name: "saving the same values twice writes one audit row", calls: [save("a"), save("a"), { op: "audit" }], expected: ["ok", "ok", `ok:${JSON.stringify([LOGIN.a, A.id, ["bio", "consent_profile", "consent_email"]])}`] },
  { name: "a blank bio is saved as none", calls: [save("a", { bio: " \t " }), read("a")], expected: ["ok", `ok:${JSON.stringify([A.id, A.full_name, null, A.phone, A.email, true, false, false, true, false])}`] },
  { name: "a bio over 2000 characters is refused", calls: [save("a", { bio: "x".repeat(2001) }), { op: "audit" }], expected: ["error:invalid", "ok:none"] },
  {
    name: "photo consent cannot go off while the photo file is public",
    calls: [{ op: "file" }, save("photo", { consentPhoto: false }), save("photo", { consentProfile: false, consentPhoto: true }), save("photo", { consentPhoto: true, bio: "Kept" })],
    expected: ["ok", "error:public_photo", "error:public_photo", "ok"],
  },
  {
    name: "the retry My profile makes after a refusal (photo and profile as saved) still saves a phone switch and the bio",
    calls: [{ op: "file" }, save("photo", { consentPhoto: false, consentPhone: true }), save("photo", { consentProfile: true, consentPhoto: true, consentPhone: true, bio: "Retry" }), read("photo")],
    expected: ["ok", "error:public_photo", "ok", `ok:${JSON.stringify([PEOPLE[2].id, PEOPLE[2].full_name, "Retry", null, null, true, true, true, true, true])}`],
  },
  { name: "photo consent cannot go off while the path names public-media (table check)", calls: [save("photo", { consentPhoto: false })], expected: ["error:public_photo"] },
  {
    name: "a member reads and turns off their own meeting reminder emails, audited with the member as actor",
    calls: [{ op: "weekly", as: "a" }, { op: "setWeekly", as: "a", on: false }, { op: "weekly", as: "a" }, { op: "audit" }, { op: "weekly", as: "b" }],
    expected: ["ok:true", "ok", "ok:false", `ok:${JSON.stringify([LOGIN.a, A.id, ["weekly_emails"]])}`, "ok:true"],
  },
  {
    name: "turning the reminder emails on when they are on changes nothing; an unlinked login reads null and cannot save",
    calls: [{ op: "setWeekly", as: "a", on: true }, { op: "audit" }, { op: "weekly", as: "none" }, { op: "setWeekly", as: "none", on: false }],
    expected: ["ok", "ok:none", "ok:null", "error:not_linked"],
  },
  {
    name: "a member reads their own invite code (16 hex characters); an unlinked login reads null",
    calls: [{ op: "invite", as: "a" }, { op: "invite", as: "b" }, { op: "invite", as: "none" }],
    expected: ['ok:"code"', 'ok:"code"', "ok:null"],
  },
];

function errorOutcome(e: unknown): Outcome {
  if (!isMemberError(e)) throw e;
  return `error:${e.code}`;
}

// The fake -----------------------------------------------------------------

const NOW = new Date("2026-12-14T00:00:00.000Z");

async function runFakeCase(calls: Call[]): Promise<Outcome[]> {
  const store = new FakeStore(null, { people: PEOPLE });
  const out: Outcome[] = [];
  for (const call of calls) {
    try {
      if (call.op === "read") out.push(`ok:${profileOf(await new FakeMemberData(store, LOGIN[call.as], () => NOW).myProfile())}`);
      else if (call.op === "save") {
        await new FakeMemberData(store, LOGIN[call.as], () => NOW).updateMyProfile(call.input);
        out.push("ok");
      } else if (call.op === "weekly") {
        out.push(`ok:${JSON.stringify(await new FakeMemberData(store, LOGIN[call.as], () => NOW).myWeeklyEmails())}`);
      } else if (call.op === "setWeekly") {
        await new FakeMemberData(store, LOGIN[call.as], () => NOW).setMyWeeklyEmails(call.on);
        out.push("ok");
      } else if (call.op === "invite") {
        const c = await new FakeMemberData(store, LOGIN[call.as], () => NOW).myInviteCode();
        out.push(`ok:${JSON.stringify(c !== null && /^[0-9a-f]{16}$/.test(c) ? "code" : c)}`);
      } else if (call.op === "audit") {
        const a = store.state.audit_log.filter((l) => l.table_name === "people").at(-1);
        out.push(a ? `ok:${JSON.stringify([a.actor, a.row_id, a.changed_columns])}` : "ok:none");
      } else {
        store.state.storage_objects.push({ bucket_id: "public-media", name: PHOTO_FILE, content_type: "image/png", size: 1, data: "", cache_control: null, created_at: NOW.toISOString() });
        out.push("ok");
      }
    } catch (e) {
      out.push(errorOutcome(e));
    }
  }
  return out;
}

describe("fake member data follows member_my_profile and member_update_profile", () => {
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
const DB = `ptc_member_contract_${RUN}`;
const pgEnv = { ...process.env, PGHOST: PG.host, PGPORT: PG.port, PGUSER: PG.user };

function pgReachable(): boolean {
  const r = spawnSync("psql", ["-X", "-At", "-d", "postgres", "-c", "select 1"], { env: pgEnv, encoding: "utf8", timeout: 5000 });
  return r.status === 0 && r.stdout.trim() === "1";
}

const reachable = pgReachable();
if (!reachable) {
  console.warn(`[member contract] SKIPPED: no Postgres at ${PG.host}:${PG.port}; the SQL half did not run.`);
}

function psql(db: string, args: string[]): string {
  const r = spawnSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db, ...args], { env: pgEnv, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr}`);
  return `${r.stdout}\n${r.stderr}`;
}

const q = (v: string | null) => (v === null ? "null" : `'${v.replace(/'/g, "''")}'`);
const b = (v: boolean) => (v ? "true" : "false");

/** One case in its own transaction (rolled back), each call as its caller. */
function caseSql(c: { calls: Call[] }, i: number): string {
  const steps = c.calls.map((call, j) => {
    const tag = `${i}.${j}`;
    if (call.op === "audit") {
      return `do $$ declare v text; begin
        select coalesce((select jsonb_build_array(actor, row_id, changed_columns)::text from public.audit_log
                          where table_name = 'people' order by at desc, ctid desc limit 1), 'none') into v;
        raise notice 'RESULT|${tag}|ok:%', v;
      end $$;`;
    }
    if (call.op === "file") {
      return `insert into storage.objects (bucket_id, name) values ('public-media', ${q(PHOTO_FILE)});
        do $$ begin raise notice 'RESULT|${tag}|ok'; end $$;`;
    }
    const body =
      call.op === "weekly"
        ? `select coalesce(public.member_weekly_emails()::text, 'null') into v;
           raise notice 'RESULT|${tag}|ok:%', v;`
        : call.op === "setWeekly"
        ? `perform public.member_set_weekly_emails(${b(call.on)});
           raise notice 'RESULT|${tag}|ok';`
        : call.op === "invite"
        ? `select coalesce(to_jsonb(case when public.member_invite_code() ~ '^[0-9a-f]{16}$' then 'code' else public.member_invite_code() end)::text, 'null') into v;
           raise notice 'RESULT|${tag}|ok:%', v;`
        : call.op === "read"
        ? `select coalesce((select jsonb_build_array(p.id, p.full_name, p.bio, p.phone, p.email, p.consent_profile, p.consent_photo,
                                                   p.consent_phone, p.consent_email, p.has_photo)::text
                              from public.member_my_profile() p), 'null') into v;
           raise notice 'RESULT|${tag}|ok:%', v;`
        : `perform public.member_update_profile(${q(call.input.bio)}, ${b(call.input.consentProfile)}, ${b(call.input.consentPhoto)},
                                                ${b(call.input.consentPhone)}, ${b(call.input.consentEmail)});
           raise notice 'RESULT|${tag}|ok';`;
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
  const users = Object.values(LOGIN).map((id, n) => `(${q(id)}, 'login${n}@example.com', now())`).join(", ");
  const people = PEOPLE.map(
    (p) =>
      `(${q(p.id)}, ${q(p.full_name)}, ${q(p.bio)}, ${q(p.photo_path)}, ${q(p.phone)}, ${q(p.email)}, ${b(p.consent_profile)}, ${b(p.consent_photo)}, ${b(p.consent_phone)}, ${b(p.consent_email)}, ${q(p.kind ?? "member")}, ${q(p.auth_user_id)})`,
  );
  return `insert into auth.users (id, email, email_confirmed_at) values ${users};
    insert into public.people (id, full_name, bio, photo_path, phone, email, consent_profile, consent_photo, consent_phone, consent_email, kind, auth_user_id)
    values ${people.join(", ")};
    delete from public.audit_log;`;
}

function sqlOutcome(raw: string): Outcome {
  const m = /^ERR\|([^|]*)\|(.*)$/.exec(raw);
  // jsonb text has spaces after commas; compare as JSON
  if (!m) return raw.startsWith("ok:") && raw !== "ok:null" && raw !== "ok:none" ? `ok:${JSON.stringify(JSON.parse(raw.slice(3)))}` : raw;
  return errorOutcome(toMemberError({ code: m[1], message: m[2] }));
}

describe.skipIf(!reachable)("fake matches the real member functions in SQL", () => {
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
