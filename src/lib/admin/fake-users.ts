/**
 * The fixed logins of the fake sign-in (tests and local runs only, see
 * src/lib/admin/auth-config.ts). Invented people, example.com addresses and
 * passwords that are not secrets. Never used with the real database.
 */
export type FakeUser = { id: string; email: string; password: string };

export const FAKE_ADMIN: FakeUser = {
  id: "ad000000-0000-4000-8000-000000000001",
  email: "admin.test@example.com",
  password: "test-admin-password",
};

/** Has a login but is not in admin_users. */
export const FAKE_MEMBER: FakeUser = {
  id: "ad000000-0000-4000-8000-000000000002",
  email: "member.test@example.com",
  password: "test-member-password",
};

/** A second login an admin can add on the Team screen. */
export const FAKE_HELPER: FakeUser = {
  id: "ad000000-0000-4000-8000-000000000003",
  email: "helper.test@example.com",
  password: "test-helper-password",
};

export const FAKE_USERS: readonly FakeUser[] = [FAKE_ADMIN, FAKE_MEMBER, FAKE_HELPER];
