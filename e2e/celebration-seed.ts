import { createHmac } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { FakeGuestbookRow, FakeState } from "../src/lib/forms/backend/fake";
import { clubSeedState } from "./club-seed";

/**
 * Test-only rows for the fake database (invented names, no real data).
 * playwright.config.ts writes them to a file the servers read at start
 * (PTC_FAKE_SEED_FILE). Servers with a fixed test clock (PTC_TEST_NOW).
 */

/** Wednesday 2 Dec 2026, 11:00 AM India time: 11 days 4 hours 45 minutes before the 3:45 PM start. */
export const T_BEFORE = "2026-12-02T05:30:00.000Z";
/** Sunday 13 Dec 2026, 3:50 PM India time: after the 3:45 PM start, before the usual 4:00 PM. */
export const T_DURING = "2026-12-13T10:20:00.000Z";
/** Sunday 13 Dec 2026, 3:44 PM India time: one minute before the start. */
export const T_ONE_MINUTE_BEFORE = "2026-12-13T10:14:00.000Z";

export const BEFORE_PORT = 3102;
export const DURING_PORT = 3103;

export const SEED_FILE = join(process.cwd(), ".fake-backend", "seed.json");

const id = (n: number) => `e2e00000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const day = (n: number, hour = 6) => new Date(Date.UTC(2026, 10, 30 - n, hour)).toISOString();

const NAMES = [
  "Anbu Test", "Bhavani Test", "Charu Test", "Deepan Test", "Elango Test", "Farida Test", "Gokul Test", "Hema Test",
  "Ilango Test", "Janani Test", "Karthi Test", "Latha Test", "Mani Test", "Nila Test", "Oviya Test", "Pari Test",
  "Revathi Test", "Selvi Test", "Tamizh Test", "Uma Test", "Vasanth Test", "Yazhini Test",
];
const RELATIONS = ["Member", "Former member", "Guest", "Toastmaster from another club", "Family or friend", null];

/** The three newest approved wishes test HTML, Tamil and emoji, and line breaks. */
export const HTML_WISH = { name: "Script Test", message: '<b>Bold?</b> <script>alert("x")</script> Happy 100th!' };
export const TAMIL_WISH = { name: "கவியா 🎤 Test", message: "வாழ்த்துகள்! 100 கூட்டங்கள் 🎉" };
export const MULTILINE_WISH = { name: "Lines Test", message: "First line\nSecond line\nThird line" };

const special: FakeGuestbookRow[] = [
  { id: id(1), display_name: HTML_WISH.name, message: HTML_WISH.message, relation: "Guest", status: "approved", created_at: "2026-12-01T09:00:00.000Z" },
  { id: id(2), display_name: TAMIL_WISH.name, message: TAMIL_WISH.message, relation: "Member", status: "approved", created_at: "2026-12-01T08:00:00.000Z" },
  { id: id(3), display_name: MULTILINE_WISH.name, message: MULTILINE_WISH.message, relation: null, status: "approved", created_at: "2026-12-01T07:00:00.000Z" },
];

const regular: FakeGuestbookRow[] = NAMES.map((name, i) => ({
  id: id(10 + i),
  display_name: name,
  message: `Congratulations on the 100th Milestone Meeting! Wish number ${i + 4}.`,
  relation: RELATIONS[i % RELATIONS.length],
  status: "approved",
  created_at: day(i),
}));

export const PENDING_WISH = { name: "Pending Test", message: "This wish is waiting for an admin." };
export const REJECTED_WISH = { name: "Rejected Test", message: "This wish was not approved." };

export const APPROVED: FakeGuestbookRow[] = [...special, ...regular]; // 25, newest first

/** An IP that has already sent 30 wishes in the last 10 minutes on the fixed-clock server. */
export const BUSY_IP = "2001:db8::31:31";
export const TEST_SALT = "test-salt-not-real";

/** A member's invite code on the default server (spec "Guest invites and follow-up"): an invented code for an invented person id. */
export const SEED_INVITE = { code: "c0dec0dec0dec0de", personId: id(95) } as const;

export function seedState(): Partial<FakeState> {
  const busy = createHmac("sha256", TEST_SALT).update(BUSY_IP).digest("hex");
  return {
    // meetings, people, awards, testimonials and officers for the club pages (e2e/club-seed.ts)
    ...clubSeedState(),
    guestbook_entries: [
      ...APPROVED,
      { id: id(90), display_name: PENDING_WISH.name, message: PENDING_WISH.message, relation: null, status: "pending", created_at: "2026-12-01T10:00:00.000Z" },
      { id: id(91), display_name: REJECTED_WISH.name, message: REJECTED_WISH.message, relation: null, status: "rejected", created_at: "2026-12-01T11:00:00.000Z" },
    ],
    invite_codes: [{ person_id: SEED_INVITE.personId, code: SEED_INVITE.code }],
    // "Send guest emails" on. Only the fixed-clock server BEFORE_PORT has a sender
    // (WEEKLY_FROM_EMAIL), so only there a guest gets the welcome at once.
    site_settings: [{ key: "guest.emails_on", value: true, is_public: false }],
    form_rate_limits: Array.from({ length: 30 }, () => ({ form: "guestbook", ip_hash: busy, created_at: "2026-12-02T05:25:00.000Z" })),
  };
}

export function writeSeed(file = SEED_FILE): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(seedState(), null, 2));
  return file;
}
