/**
 * Contract test for the fake storage (GA1 to GA3, GA5): the fake admin data
 * must answer like the database's storage policies, the PT409 guards and the
 * table checks (20261202090400_storage.sql, 20261202090700_newsletter_files.sql,
 * and the photo kinds of 20261203090000_photo_kinds.sql: one published poster per meeting;
 * people.photo_path with its consent check and guard).
 * Every case runs against the fake. When a Postgres is reachable (default
 * 127.0.0.1:54329; PTC_CONTRACT_PG* to override) the same steps also run as
 * SQL against a fresh database built from supabase/tests/shim.sql and every
 * migration, as the authenticated admin, the way PostgREST and Storage do:
 * an upload is an insert into storage.objects, a move an update of bucket_id,
 * a delete a delete. Without Postgres that half is reported skipped.
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { FakeStore } from "@/lib/forms/backend/fake";
import { fakeUpload } from "@/lib/media/fake-storage";
import { FakeAdminData } from "./fake-data";
import { FAKE_ADMIN } from "./fake-users";
import { toAdminError } from "./supabase-data";
import { isAdminError, type MediaBucket, type NewsletterPatch, type PhotoPatch } from "./types";

const NOW = new Date("2026-12-02T06:00:00.000Z");
const MEETING_ID = "0e000000-0000-4000-8000-000000000105";
const PHOTO = "0f000000-0000-4000-8000-000000000001";
const ISSUE = "0a000000-0000-4000-8000-000000000001";
/** Another photo of the same meeting: an already published poster. */
const POSTER = "0f000000-0000-4000-8000-000000000002";
const PERSON = "5e000000-0000-4000-8000-000000000001";

/** The people columns a person step may change (the rest keep their values). */
type PersonPatch = { fullName?: string; photoPath?: string | null; consentProfile?: boolean; consentPhoto?: boolean };

type Step =
  | { op: "upload"; name: string }
  | { op: "move"; name: string; from: MediaBucket; to: MediaBucket }
  | { op: "remove"; bucket: MediaBucket; name: string }
  | { op: "addPhoto"; path: string }
  | { op: "addPublishedPoster"; path: string }
  | { op: "photo"; patch: PhotoPatch }
  | { op: "deletePhoto" }
  | { op: "addIssue"; pdf: string | null; published: boolean }
  | { op: "issue"; patch: NewsletterPatch }
  | { op: "deleteIssue" }
  | { op: "addPerson"; path: string | null; consent: boolean }
  | { op: "person"; patch: PersonPatch };

/** "ok" or the error code (details differ in wording between the two, codes do not). */
type Outcome = string;

const PRIV = (n: string) => `private-media/${n}`;
const PUB = (n: string) => `public-media/${n}`;
const P = "photos/105/c0ffee00-0001.webp";
const D = "newsletters/7/c0ffee00-0002.pdf";
const F = "people/c0ffee00-0004.webp";

const CASES: { name: string; steps: Step[]; expected: Outcome[] }[] = [
  {
    name: "GA1 a photo without consent cannot move into public-media",
    steps: [{ op: "upload", name: P }, { op: "addPhoto", path: PRIV(P) }, { op: "move", name: P, from: "private-media", to: "public-media" }],
    expected: ["ok", "ok", "storage_refused"],
  },
  {
    name: "GA1 a photo row cannot name public-media without consent",
    steps: [{ op: "upload", name: P }, { op: "addPhoto", path: PRIV(P) }, { op: "photo", patch: { storagePath: PUB(P) } }],
    expected: ["ok", "ok", "invalid"],
  },
  {
    name: "GA2 publish order: row with consent and public path, then the file; withdraw: file back first, then the row",
    steps: [
      { op: "upload", name: P },
      { op: "addPhoto", path: PRIV(P) },
      { op: "photo", patch: { consentConfirmed: true, storagePath: PUB(P), altText: "Members" } },
      { op: "move", name: P, from: "private-media", to: "public-media" },
      { op: "photo", patch: { published: true } },
      { op: "photo", patch: { consentConfirmed: false } },
      { op: "photo", patch: { published: false, caption: "Still public" } },
      { op: "move", name: P, from: "public-media", to: "private-media" },
      { op: "photo", patch: { consentConfirmed: false, storagePath: PRIV(P) } },
    ],
    expected: ["ok", "ok", "ok", "ok", "ok", "public_file", "ok", "ok", "ok"],
  },
  {
    name: "GA3 a public photo's row cannot be deleted before its file; after removing the file it can",
    steps: [
      { op: "upload", name: P },
      { op: "addPhoto", path: PRIV(P) },
      { op: "photo", patch: { consentConfirmed: true, storagePath: PUB(P) } },
      { op: "move", name: P, from: "private-media", to: "public-media" },
      { op: "deletePhoto" },
      { op: "remove", bucket: "public-media", name: P },
      { op: "deletePhoto" },
    ],
    expected: ["ok", "ok", "ok", "ok", "public_file", "ok", "ok"],
  },
  {
    name: "GA5 a draft issue cannot point at public-media, and its file cannot move there",
    steps: [
      { op: "upload", name: D },
      { op: "addIssue", pdf: PRIV(D), published: false },
      { op: "issue", patch: { pdfPath: PUB(D) } },
      { op: "move", name: D, from: "private-media", to: "public-media" },
    ],
    expected: ["ok", "ok", "invalid", "storage_refused"],
  },
  {
    name: "GA5 publishing an issue, then unpublishing in the right and the wrong order",
    steps: [
      { op: "upload", name: D },
      { op: "addIssue", pdf: PRIV(D), published: false },
      { op: "issue", patch: { published: true, pdfPath: PUB(D) } },
      { op: "move", name: D, from: "private-media", to: "public-media" },
      { op: "issue", patch: { published: false, pdfPath: PRIV(D) } },
      { op: "deleteIssue" },
      { op: "issue", patch: { title: "Renamed while public" } },
      { op: "move", name: D, from: "public-media", to: "private-media" },
      { op: "issue", patch: { published: false, pdfPath: PRIV(D) } },
      { op: "remove", bucket: "private-media", name: D },
      { op: "deleteIssue" },
    ],
    expected: ["ok", "ok", "ok", "ok", "public_file", "public_file", "ok", "ok", "ok", "ok", "ok"],
  },
  {
    name: "photo kinds: one published poster per meeting; a second can be kept unpublished; other kinds are free",
    steps: [
      { op: "addPublishedPoster", path: PRIV("photos/105/c0ffee00-0003.webp") },
      { op: "addPhoto", path: PRIV(P) },
      { op: "photo", patch: { kind: "poster", consentConfirmed: true } },
      { op: "photo", patch: { published: true } },
      { op: "photo", patch: { kind: "group", published: true } },
      { op: "photo", patch: { kind: "winner" } },
      { op: "photo", patch: { kind: "poster" } },
    ],
    expected: ["ok", "ok", "ok", "duplicate", "ok", "ok", "duplicate"],
  },
  {
    name: "photo kinds: only poster, group, winner and moment",
    steps: [{ op: "addPhoto", path: PRIV(P) }, { op: "photo", patch: { kind: "banner" as never } }],
    expected: ["ok", "invalid"],
  },
  {
    name: "people: a photo path may name public-media only with Show their photo on",
    steps: [
      { op: "upload", name: F },
      { op: "addPerson", path: PRIV(F), consent: false },
      { op: "person", patch: { photoPath: PUB(F) } },
      { op: "person", patch: { consentPhoto: true, photoPath: PUB(F) } },
    ],
    expected: ["ok", "ok", "public_file", "ok"],
  },
  {
    name: "people: the file may move into public-media only with both consents on the row that points at it",
    steps: [
      { op: "upload", name: F },
      { op: "addPerson", path: PRIV(F), consent: false },
      { op: "person", patch: { consentPhoto: true, photoPath: PUB(F) } },
      { op: "move", name: F, from: "private-media", to: "public-media" },
      { op: "person", patch: { consentProfile: true } },
      { op: "move", name: F, from: "private-media", to: "public-media" },
    ],
    expected: ["ok", "ok", "ok", "storage_refused", "ok", "ok"],
  },
  {
    name: "people: withdraw order: while the file is public no consent may go off and the path may not change; file back first, then the row",
    steps: [
      { op: "upload", name: F },
      { op: "addPerson", path: PUB(F), consent: true },
      { op: "move", name: F, from: "private-media", to: "public-media" },
      { op: "person", patch: { consentPhoto: false } },
      { op: "person", patch: { consentProfile: false } },
      { op: "person", patch: { photoPath: PRIV(F) } },
      { op: "person", patch: { photoPath: null } },
      { op: "person", patch: { fullName: "Renamed Invented Test" } },
      { op: "move", name: F, from: "public-media", to: "private-media" },
      { op: "person", patch: { consentProfile: false, photoPath: PRIV(F) } },
    ],
    expected: ["ok", "ok", "ok", "public_file", "public_file", "public_file", "public_file", "ok", "ok", "ok"],
  },
  {
    name: "people: with no public file a consent may go off (the path check still needs Show their photo)",
    steps: [
      { op: "addPerson", path: PUB(F), consent: true },
      { op: "person", patch: { consentProfile: false } },
      { op: "person", patch: { consentPhoto: false } },
      { op: "person", patch: { consentPhoto: false, photoPath: null } },
    ],
    expected: ["ok", "ok", "public_file", "ok"],
  },
  {
    name: "people: an empty name is refused",
    steps: [{ op: "addPerson", path: null, consent: false }, { op: "person", patch: { fullName: " " } }],
    expected: ["ok", "invalid"],
  },
  {
    name: "moving a file that is not there is not found",
    steps: [{ op: "move", name: P, from: "private-media", to: "public-media" }],
    expected: ["not_found"],
  },
];

const code = (e: unknown): Outcome => {
  if (!isAdminError(e)) throw e;
  return e.code;
};

// The fake --------------------------------------------------------------------

async function runFake(steps: Step[]): Promise<Outcome[]> {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: NOW.toISOString() }],
    meetings: [{ id: MEETING_ID, number: 105, title: "Meeting #105", theme: null, starts_at: NOW.toISOString(), ends_at: null, status: "published", kind: "regular", venue_override: null, agenda: [] }],
  });
  const data = new FakeAdminData(store, FAKE_ADMIN.id, () => NOW);
  const out: Outcome[] = [];
  for (const s of steps) {
    try {
      switch (s.op) {
        case "upload": {
          const t = await data.createUploadUrl(s.name);
          const token = new URL(t.url, "http://x").searchParams.get("token")!;
          const r = fakeUpload(store, { name: s.name, token, bytes: new Uint8Array([1]), contentType: null, cacheControl: null, now: NOW });
          if (r.status !== 200) throw new Error(r.message);
          break;
        }
        case "move":
          await data.moveFile(s.name, s.from, s.to);
          break;
        case "remove":
          await data.removeFile(s.bucket, s.name);
          break;
        case "addPhoto":
          {
            // the fixed id the SQL half uses
            const id = await data.insertPhoto({ meetingId: MEETING_ID, storagePath: s.path, caption: null, altText: null });
            store.state.photos.find((p) => p.id === id)!.id = PHOTO;
          }
          break;
        case "addPublishedPoster":
          {
            const id = await data.insertPhoto({ meetingId: MEETING_ID, storagePath: s.path, caption: null, altText: "Poster", kind: "poster" });
            store.state.photos.find((p) => p.id === id)!.id = POSTER;
            await data.updatePhoto(POSTER, { consentConfirmed: true, published: true });
          }
          break;
        case "photo":
          await data.updatePhoto(PHOTO, s.patch);
          break;
        case "deletePhoto":
          await data.deletePhoto(PHOTO);
          break;
        case "addIssue":
          {
            const id = await data.insertNewsletter({ issueNumber: 7, title: "Test issue", publishedOn: null, pdfPath: s.pdf, coverPath: null, published: s.published });
            store.state.newsletters.find((n) => n.id === id)!.id = ISSUE;
          }
          break;
        case "issue":
          await data.updateNewsletter(ISSUE, s.patch);
          break;
        case "deleteIssue":
          await data.deleteNewsletter(ISSUE);
          break;
        case "addPerson":
          {
            const id = await data.savePerson(null, {
              fullName: "Invented Person Test",
              kind: "member",
              bio: null,
              phone: null,
              email: null,
              consentProfile: s.consent,
              consentPhoto: s.consent,
              consentPhone: false,
              consentEmail: false,
              photoPath: s.path,
            });
            store.state.people.find((p) => p.id === id)!.id = PERSON;
          }
          break;
        case "person": {
          const p = (await data.getPerson(PERSON))!;
          await data.savePerson(PERSON, { ...p, ...s.patch });
          break;
        }
      }
      out.push("ok");
    } catch (e) {
      out.push(code(e));
    }
  }
  return out;
}

describe("fake storage follows the storage policies and guards", () => {
  for (const c of CASES) {
    it(c.name, async () => {
      expect(await runFake(c.steps)).toEqual(c.expected);
    });
  }
});

// The real rules in SQL --------------------------------------------------------

const PG = {
  host: process.env.PTC_CONTRACT_PGHOST ?? "127.0.0.1",
  port: process.env.PTC_CONTRACT_PGPORT ?? "54329",
  user: process.env.PTC_CONTRACT_PGUSER ?? "postgres",
};
const DB = `ptc_storage_contract_${Math.random().toString(36).slice(2, 8)}`;
const pgEnv = { ...process.env, PGHOST: PG.host, PGPORT: PG.port, PGUSER: PG.user };

function pgReachable(): boolean {
  const r = spawnSync("psql", ["-X", "-At", "-d", "postgres", "-c", "select 1"], { env: pgEnv, encoding: "utf8", timeout: 5000 });
  return r.status === 0 && r.stdout.trim() === "1";
}

const reachable = pgReachable();
if (!reachable) console.warn(`[storage contract] SKIPPED: no Postgres at ${PG.host}:${PG.port}; the SQL half did not run.`);

function psql(db: string, args: string[]): void {
  const r = spawnSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db, ...args], { env: pgEnv, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr}`);
}

const q = (v: string | null | number | boolean | undefined) =>
  v === null || v === undefined ? "null" : typeof v === "string" ? `'${v.replace(/'/g, "''")}'` : String(v);

const PHOTO_COLS: Record<keyof PhotoPatch, string> = {
  storagePath: "storage_path",
  caption: "caption",
  altText: "alt_text",
  consentConfirmed: "consent_confirmed",
  published: "published",
  sortOrder: "sort_order",
  kind: "kind",
};
const ISSUE_COLS: Record<keyof NewsletterPatch, string> = {
  issueNumber: "issue_number",
  title: "title",
  publishedOn: "published_on",
  pdfPath: "pdf_path",
  coverPath: "cover_path",
  published: "published",
};

const PERSON_COLS: Record<keyof PersonPatch, string> = {
  fullName: "full_name",
  photoPath: "photo_path",
  consentProfile: "consent_profile",
  consentPhoto: "consent_photo",
};

const sets = <T extends object>(patch: T, cols: Record<keyof T, string>) =>
  (Object.entries(patch) as [keyof T, unknown][]).map(([k, v]) => `${cols[k]} = ${q(v as string)}`).join(", ");

/** Each step's SQL; `rows` steps report not_found when nothing matched (as Storage does). */
function stepSql(s: Step): { sql: string; storage: boolean; rows: boolean } {
  switch (s.op) {
    case "upload":
      return { sql: `insert into storage.objects (bucket_id, name) values ('private-media', ${q(s.name)})`, storage: true, rows: false };
    case "move":
      return { sql: `update storage.objects set bucket_id = ${q(s.to)} where bucket_id = ${q(s.from)} and name = ${q(s.name)}`, storage: true, rows: true };
    case "remove":
      return { sql: `delete from storage.objects where bucket_id = ${q(s.bucket)} and name = ${q(s.name)}`, storage: true, rows: false };
    case "addPhoto":
      return { sql: `insert into public.photos (id, meeting_id, storage_path) values (${q(PHOTO)}, ${q(MEETING_ID)}, ${q(s.path)})`, storage: false, rows: false };
    case "addPublishedPoster":
      return {
        sql: `insert into public.photos (id, meeting_id, storage_path, alt_text, kind, consent_confirmed, published) values (${q(POSTER)}, ${q(MEETING_ID)}, ${q(s.path)}, 'Poster', 'poster', true, true)`,
        storage: false,
        rows: false,
      };
    case "photo":
      return { sql: `update public.photos set ${sets(s.patch, PHOTO_COLS)} where id = ${q(PHOTO)}`, storage: false, rows: true };
    case "deletePhoto":
      return { sql: `delete from public.photos where id = ${q(PHOTO)}`, storage: false, rows: true };
    case "addIssue":
      return {
        sql: `insert into public.newsletters (id, issue_number, title, pdf_path, published) values (${q(ISSUE)}, 7, 'Test issue', ${q(s.pdf)}, ${q(s.published)})`,
        storage: false,
        rows: false,
      };
    case "issue":
      return { sql: `update public.newsletters set ${sets(s.patch, ISSUE_COLS)} where id = ${q(ISSUE)}`, storage: false, rows: true };
    case "deleteIssue":
      return { sql: `delete from public.newsletters where id = ${q(ISSUE)}`, storage: false, rows: true };
    case "addPerson":
      return {
        sql: `insert into public.people (id, full_name, photo_path, consent_profile, consent_photo) values (${q(PERSON)}, 'Invented Person Test', ${q(s.path)}, ${q(s.consent)}, ${q(s.consent)})`,
        storage: false,
        rows: false,
      };
    case "person":
      return { sql: `update public.people set ${sets(s.patch, PERSON_COLS)} where id = ${q(PERSON)}`, storage: false, rows: true };
  }
}

function caseSql(c: { steps: Step[] }, i: number): string {
  const body = c.steps.map((s, j) => {
    const { sql, rows } = stepSql(s);
    return `do $$ declare n integer; st text; msg text; begin
        ${sql}; get diagnostics n = row_count;
        raise notice 'RESULT|${i}.${j}|%', case when ${rows} and n = 0 then 'ERR|PGRST116|none' else 'ok' end;
      exception when others then
        get stacked diagnostics st = returned_sqlstate, msg = message_text;
        raise notice 'RESULT|${i}.${j}|ERR|%|%', st, msg;
      end $$;`;
  });
  return [
    "begin;",
    `select set_config('request.jwt.claims', '{"sub":"${FAKE_ADMIN.id}","role":"authenticated"}', true);`,
    "set local role authenticated;",
    ...body,
    "rollback;",
  ].join("\n");
}

function sqlOutcome(raw: string, step: Step): Outcome {
  if (raw === "ok") return "ok";
  const m = /^ERR\|([^|]*)\|(.*)$/.exec(raw);
  if (!m) return raw;
  // Storage answers a policy refusal with 403 "new row violates row-level security policy".
  if (stepSql(step).storage && m[1] === "42501") return "storage_refused";
  if (step.op === "move" && m[1] === "PGRST116") return "not_found";
  return code(toAdminError({ code: m[1], message: m[2] }));
}

describe.skipIf(!reachable)("fake matches the real storage rules in SQL", () => {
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
      psql(DB, [
        "-1",
        "-c",
        `insert into auth.users (id, email, email_confirmed_at) values (${q(FAKE_ADMIN.id)}, ${q(FAKE_ADMIN.email)}, now());
         insert into public.admin_users (user_id) values (${q(FAKE_ADMIN.id)});
         insert into public.meetings (id, number, title, starts_at, status) values (${q(MEETING_ID)}, 105, 'Meeting #105', now(), 'published');`,
      ]);
      const run = spawnSync("psql", ["-X", "-q", "-d", DB], {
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
      expect(c.steps.map((s, j) => sqlOutcome(outcomes.get(`${i}.${j}`) ?? "missing", s))).toEqual(c.expected);
    });
  });
});
