/**
 * Two-step sign-in for admins on the fake store (tests and local runs only):
 * the same rules as supabase/migrations/20270102090000_admin_second_step.sql,
 * function by function. The contract test (team-contract.test.ts) runs the
 * same cases against these and against the real SQL functions.
 *
 * `passed` everywhere means: this session passed the authenticator app code
 * (the token's aal is aal2 and its amr lists totp).
 */
import type { FakeAdminRow, FakeState, FakeStore } from "@/lib/forms/backend/fake";
import { AdminError, type AdminRow, type SecondStepState } from "./types";

const verifiedFactors = (s: FakeState, userId: string) => s.mfa_factors.filter((f) => f.user_id === userId && f.status === "verified");

/** private.admin_second_step_confirmed(): the recorded app is still set up, is an authenticator app and is the login's only one. */
export function fakeSecondStepConfirmed(s: FakeState, userId: string): boolean {
  const row = s.admin_users.find((a) => a.user_id === userId);
  if (!row?.second_step_factor_id) return false;
  const verified = verifiedFactors(s, userId);
  return verified.length === 1 && verified[0].id === row.second_step_factor_id && verified[0].factor_type === "totp";
}

/** public.is_admin() */
export function fakeIsAdmin(s: FakeState, userId: string, passed: boolean): boolean {
  const row = s.admin_users.find((a) => a.user_id === userId);
  if (!row) return false;
  if (row.second_step_factor_id) return fakeSecondStepConfirmed(s, userId) && passed;
  return !s.admin_security.second_step_required && verifiedFactors(s, userId).length === 0;
}

/** public.admin_second_step_state() */
export function fakeSecondStepState(s: FakeState, userId: string, passed: boolean): SecondStepState {
  const row = s.admin_users.find((a) => a.user_id === userId);
  if (!row) return { listed: false, required: false, hasVerifiedFactor: false, confirmed: false, aal2: false, recorded: false };
  return {
    listed: true,
    required: s.admin_security.second_step_required,
    hasVerifiedFactor: verifiedFactors(s, userId).length > 0,
    confirmed: fakeSecondStepConfirmed(s, userId),
    aal2: passed,
    recorded: Boolean(row.second_step_factor_id),
  };
}

function audit(s: FakeState, actor: string, table: string, rowId: string, columns: string[], at: Date): void {
  s.audit_log.push({ actor, table_name: table, row_id: rowId, action: "update", changed_columns: columns, at: at.toISOString() });
}

const RECORD_COLUMNS = ["second_step_factor_id", "second_step_confirmed_at", "second_step_confirmed_by"];

function record(store: FakeStore, row: FakeAdminRow, factorId: string, by: string, at: Date): void {
  row.second_step_factor_id = factorId;
  row.second_step_confirmed_at = at.toISOString();
  row.second_step_confirmed_by = by;
  audit(store.state, by, "admin_users", row.user_id, RECORD_COLUMNS, at);
  store.persist();
}

/** The login's one verified authenticator app, or a refusal (second_step_not_set_up). */
function onlyVerifiedApp(s: FakeState, userId: string) {
  const verified = verifiedFactors(s, userId);
  if (verified.length !== 1 || verified[0].factor_type !== "totp") throw new AdminError("second_step", "second_step_not_set_up");
  return verified[0];
}

/** public.admin_confirm_own_second_step() */
export function fakeConfirmOwnSecondStep(store: FakeStore, userId: string, passed: boolean, at: Date): void {
  const s = store.state;
  const row = s.admin_users.find((a) => a.user_id === userId);
  if (!row || !passed) throw new AdminError("not_allowed");
  if (row.second_step_factor_id) throw new AdminError("second_step", "second_step_already_recorded");
  if (s.admin_security.second_step_required) throw new AdminError("second_step", "second_step_required");
  record(store, row, onlyVerifiedApp(s, userId).id, userId, at);
}

/** public.admin_confirm_second_step() */
export function fakeConfirmSecondStep(store: FakeStore, userId: string, passed: boolean, targetId: string, at: Date): void {
  const s = store.state;
  if (!fakeIsAdmin(s, userId, passed) || !fakeSecondStepConfirmed(s, userId)) throw new AdminError("not_allowed");
  if (!targetId || targetId === userId) throw new AdminError("invalid", "Another admin confirms your two-step sign-in, not you.");
  const row = s.admin_users.find((a) => a.user_id === targetId);
  if (!row) throw new AdminError("not_found", "admin");
  const app = onlyVerifiedApp(s, targetId);
  if (Date.parse(app.created_at) < Date.parse(row.created_at)) throw new AdminError("second_step", "second_step_older_than_admin");
  if (row.second_step_factor_id === app.id) return; // already confirmed with this app
  record(store, row, app.id, userId, at);
}

/** public.admin_require_second_step() */
export function fakeRequireSecondStep(store: FakeStore, userId: string, passed: boolean, at: Date): void {
  const s = store.state;
  if (!fakeIsAdmin(s, userId, passed) || !fakeSecondStepConfirmed(s, userId)) throw new AdminError("not_allowed");
  if (s.admin_security.second_step_required) return; // already on
  if (s.admin_users.filter((a) => fakeSecondStepConfirmed(s, a.user_id)).length < 2) throw new AdminError("second_step", "needs_two_confirmed_admins");
  s.admin_security = { second_step_required: true, required_at: at.toISOString(), required_by: userId };
  audit(s, userId, "admin_security", "true", ["second_step_required", "required_at", "required_by"], at);
  store.persist();
}

/** The three two-step columns of public.admin_list_admins() for one admin row. */
export function fakeSecondStepOf(s: FakeState, row: FakeAdminRow): Pick<AdminRow, "secondStep" | "secondStepConfirmedAt" | "secondStepSetUpAt"> {
  const confirmed = fakeSecondStepConfirmed(s, row.user_id);
  // the recorded app first, then the newest
  const app = verifiedFactors(s, row.user_id).sort(
    (a, b) => Number(b.id === row.second_step_factor_id) - Number(a.id === row.second_step_factor_id) || b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id),
  )[0];
  return {
    secondStep: confirmed ? "confirmed" : app ? "waiting" : "none",
    secondStepConfirmedAt: confirmed ? (row.second_step_confirmed_at ?? null) : null,
    secondStepSetUpAt: app?.created_at ?? null,
  };
}
