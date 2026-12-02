/**
 * The fake sign-in for tests and local runs (PTC_ADMIN_AUTH=fake, refused in
 * production by auth-config.ts). Sessions are a cookie holding the user id and
 * an HMAC of it, so the proxy can check them without shared memory. Passwords
 * are the fixed ones in fake-users.ts; a reset changes them in memory only.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { FAKE_USERS, type FakeUser } from "./fake-users";

export const FAKE_SESSION_COOKIE = "ptc-fake-admin-session";

function sign(key: string, value: string): string {
  return createHmac("sha256", key).update(value).digest("hex");
}

export function fakeSessionValue(key: string, userId: string): string {
  return `${userId}.${sign(key, `session:${userId}`)}`;
}

/** The user a session cookie belongs to, or null when it is missing or forged. */
export function fakeSessionUser(key: string, value: string | undefined): FakeUser | null {
  if (!value) return null;
  const dot = value.lastIndexOf(".");
  if (dot < 1) return null;
  const id = value.slice(0, dot);
  const given = Buffer.from(value.slice(dot + 1));
  const expected = Buffer.from(sign(key, `session:${id}`));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return FAKE_USERS.find((u) => u.id === id) ?? null;
}

/** A one-time-looking recovery token for the fake reset email. */
export function fakeRecoveryToken(key: string, userId: string): string {
  return `${userId}.${sign(key, `recovery:${userId}`)}`;
}

export function fakeRecoveryUser(key: string, token: string): FakeUser | null {
  const dot = token.lastIndexOf(".");
  if (dot < 1) return null;
  const id = token.slice(0, dot);
  if (token !== fakeRecoveryToken(key, id)) return null;
  return FAKE_USERS.find((u) => u.id === id) ?? null;
}

const PASSWORDS = Symbol.for("ptc.fakeAdmin.passwords");
type Holder = { [PASSWORDS]?: Map<string, string> };

function passwords(): Map<string, string> {
  const h = globalThis as Holder;
  h[PASSWORDS] ??= new Map(FAKE_USERS.map((u) => [u.id, u.password]));
  return h[PASSWORDS];
}

export function fakeCheckPassword(email: string, password: string): FakeUser | null {
  const user = FAKE_USERS.find((u) => u.email === email.trim().toLowerCase());
  if (!user) return null;
  return passwords().get(user.id) === password ? user : null;
}

export function fakeSetPassword(userId: string, password: string): void {
  passwords().set(userId, password);
}

export function fakeUserByEmail(email: string): FakeUser | null {
  return FAKE_USERS.find((u) => u.email === email.trim().toLowerCase()) ?? null;
}
