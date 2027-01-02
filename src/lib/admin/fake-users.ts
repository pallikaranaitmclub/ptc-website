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

/**
 * Two-step sign-in: an admin whose authenticator app is set up and recorded in the two-step test seeds,
 * and an admin whose app is set up but waits for another admin to confirm it. The keys are the
 * authenticator keys of those test apps (base32, invented), so tests can work out the 6 digit codes.
 */
export const FAKE_STEP_ADMIN: FakeUser = {
  id: "ad000000-0000-4000-8000-000000000008",
  email: "step.admin@example.com",
  password: "test-step-admin-password",
  emailConfirmed: true,
};
export const FAKE_STEP_ADMIN_KEY = "ORSXG5BNON2GK4BNMFSG22LOFVVWK6JR";

export const FAKE_WAITING_ADMIN: FakeUser = {
  id: "ad000000-0000-4000-8000-000000000009",
  email: "waiting.admin@example.com",
  password: "test-waiting-admin-password",
  emailConfirmed: true,
};
export const FAKE_WAITING_ADMIN_KEY = "ORSXG5BNO5QWS5DJNZTS2YLENVUW4LLL";

export const FAKE_USERS: readonly FakeUser[] = [
  FAKE_ADMIN,
  FAKE_MEMBER,
  FAKE_HELPER,
  FAKE_UNCONFIRMED,
  FAKE_PROFILE_MEMBER,
  FAKE_BOOKING_MEMBER,
  FAKE_PASSWORD_MEMBER,
  FAKE_STEP_ADMIN,
  FAKE_WAITING_ADMIN,
];
