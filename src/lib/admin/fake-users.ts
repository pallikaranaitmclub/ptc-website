/**
 * The fixed logins of the fake sign-in (tests and local runs only, see
 * src/lib/admin/auth-config.ts). Invented people, example.com addresses and
 * passwords that are not secrets. Never used with the real database.
 */
export type FakeUser = { id: string; email: string; password: string; /** auth.users.email_confirmed_at is set */ emailConfirmed: boolean };

export const FAKE_ADMIN: FakeUser = {
  id: "ad000000-0000-4000-8000-000000000001",
  email: "admin.test@example.com",
  password: "test-admin-password",
  emailConfirmed: true,
};

/** Has a login but is not in admin_users. */
export const FAKE_MEMBER: FakeUser = {
  id: "ad000000-0000-4000-8000-000000000002",
  email: "member.test@example.com",
  password: "test-member-password",
  emailConfirmed: true,
};

/** A second login an admin can add on the Team screen. */
export const FAKE_HELPER: FakeUser = {
  id: "ad000000-0000-4000-8000-000000000003",
  email: "helper.test@example.com",
  password: "test-helper-password",
  emailConfirmed: true,
};

/** Invited but never accepted the invite: cannot sign in or be added as an admin. */
export const FAKE_UNCONFIRMED: FakeUser = {
  id: "ad000000-0000-4000-8000-000000000004",
  email: "invited.test@example.com",
  password: "test-invited-password",
  emailConfirmed: false,
};

/** A member whose login is linked to a people row (people.auth_user_id) in the test seeds: signs in at /members/login. */
export const FAKE_PROFILE_MEMBER: FakeUser = {
  id: "ad000000-0000-4000-8000-000000000005",
  email: "member.profile@example.com",
  password: "test-profile-password",
  emailConfirmed: true,
};

/** A second linked member for the role booking browser tests, so their sign-in codes never mix with FAKE_PROFILE_MEMBER's. */
export const FAKE_BOOKING_MEMBER: FakeUser = {
  id: "ad000000-0000-4000-8000-000000000006",
  email: "booking.member@example.com",
  password: "test-booking-password",
  emailConfirmed: true,
};

/** Has a login but no people row; only the member password browser test uses it, because it changes the password. */
export const FAKE_PASSWORD_MEMBER: FakeUser = {
  id: "ad000000-0000-4000-8000-000000000007",
  email: "password.member@example.com",
  password: "test-old-member-password",
  emailConfirmed: true,
};

export const FAKE_USERS: readonly FakeUser[] = [FAKE_ADMIN, FAKE_MEMBER, FAKE_HELPER, FAKE_UNCONFIRMED, FAKE_PROFILE_MEMBER, FAKE_BOOKING_MEMBER, FAKE_PASSWORD_MEMBER];
