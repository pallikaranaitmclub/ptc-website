import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { FakeState } from "../src/lib/forms/backend/fake";
import { FAKE_ADMIN, FAKE_STEP_ADMIN, FAKE_STEP_ADMIN_KEY, FAKE_WAITING_ADMIN, FAKE_WAITING_ADMIN_KEY } from "../src/lib/admin/fake-users";

/**
 * Two-step sign-in for admins (port 3107, fake sign-in, its own store and
 * build copy, clock fixed at T_BEFORE). Three admins: FAKE_ADMIN has no
 * authenticator app; FAKE_STEP_ADMIN has one, set up and recorded;
 * FAKE_WAITING_ADMIN set up a new app after an earlier one and waits for
 * another admin to confirm it. FAKE_MEMBER has a login and is not an admin.
 * The switch "Require two-step sign-in for all admins" starts off; the spec
 * turns it on, which is why this server is not shared with other tests.
 */
export const TWO_STEP_PORT = 3107;
export const TWO_STEP_URL = `http://localhost:${TWO_STEP_PORT}`;
export const TWO_STEP_SEED_FILE = join(process.cwd(), ".fake-backend", "two-step-seed.json");

const factor = (n: number) => `fac5eed0-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ADDED = "2026-11-01T00:00:00.000Z";

export const SEED_TWO_STEP = {
  stepFactor: factor(1),
  waitingFactor: factor(3),
  /** When the waiting admin's app was set up: 1 Dec 2026, 9:30 AM India time. */
  waitingSetUpAt: "2026-12-01T04:00:00.000Z",
} as const;

export function twoStepSeedState(): Partial<FakeState> {
  return {
    admin_users: [
      { user_id: FAKE_ADMIN.id, added_by: null, created_at: ADDED },
      { user_id: FAKE_STEP_ADMIN.id, added_by: FAKE_ADMIN.id, created_at: ADDED, second_step_factor_id: SEED_TWO_STEP.stepFactor, second_step_confirmed_at: "2026-11-20T05:00:00.000Z", second_step_confirmed_by: FAKE_STEP_ADMIN.id },
      // the app recorded here (factor 2) is gone; a new one (factor 3) is set up and not confirmed yet
      { user_id: FAKE_WAITING_ADMIN.id, added_by: FAKE_ADMIN.id, created_at: ADDED, second_step_factor_id: factor(2), second_step_confirmed_at: "2026-11-21T05:00:00.000Z", second_step_confirmed_by: FAKE_WAITING_ADMIN.id },
    ],
    mfa_factors: [
      { id: SEED_TWO_STEP.stepFactor, user_id: FAKE_STEP_ADMIN.id, status: "verified", factor_type: "totp", created_at: "2026-11-20T04:59:00.000Z", secret: FAKE_STEP_ADMIN_KEY },
      { id: SEED_TWO_STEP.waitingFactor, user_id: FAKE_WAITING_ADMIN.id, status: "verified", factor_type: "totp", created_at: SEED_TWO_STEP.waitingSetUpAt, secret: FAKE_WAITING_ADMIN_KEY },
    ],
  };
}

export function writeTwoStepSeed(): string {
  mkdirSync(dirname(TWO_STEP_SEED_FILE), { recursive: true });
  writeFileSync(TWO_STEP_SEED_FILE, JSON.stringify(twoStepSeedState()));
  return TWO_STEP_SEED_FILE;
}
