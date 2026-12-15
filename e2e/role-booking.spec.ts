import { expect, test, type Page } from "@playwright/test";
import { FAKE_ADMIN, FAKE_BOOKING_MEMBER } from "../src/lib/admin/fake-users";
import { MEMBER_MESSAGES } from "../src/lib/members/messages";
import { ADMIN_URL, SEED_BOOKING, SEED_T360 } from "./admin-seed";
import { expectNotice, hasSidewaysScroll, signIn, submit } from "./admin-helpers";
import { readStore, waitForTurnstile } from "./forms-helpers";

/**
 * Role booking on the website (slice 1) on the admin server (port 3104, fake
 * store seeded by admin-seed.ts, clock fixed at 11:00 AM India on Wednesday
 * 2 Dec 2026). Meeting #98 (Sun 10 Jan 2027) is switched to "Book on
 * website". The tests run in order on one store. Withdrawing inside 24 hours
 * (scenario 4) needs a clock next to the meeting: the unit and SQL tests
 * cover it (site-booking.test.ts, 20_site_role_booking_test.sql).
 */
test.use({ baseURL: ADMIN_URL });
test.describe.configure({ mode: "serial" });

const PAGE = `/meetings/${SEED_BOOKING.number}`;
const store = () => readStore(3104);
const latestCode = (email: string) => /\b(\d{6})\b/.exec(store().outbox.filter((m) => m.to === email).at(-1)?.text ?? "")?.[1] ?? "";
const row = (page: Page, role: string) => page.getByTestId("slot-row").and(page.locator(`[data-slot="${role}"]`));
const slotOf = (role: string) => store().meeting_role_slots.find((s) => s.meeting_id === SEED_BOOKING.meetingId && s.role_name === role);

async function memberSignIn(page: Page): Promise<void> {
  await page.goto("/members/login");
  await page.getByLabel("Email").fill(FAKE_BOOKING_MEMBER.email);
  await waitForTurnstile(page);
  await submit(page, page.getByRole("button", { name: "Send me a code" }));
  await expectNotice(page, MEMBER_MESSAGES.codeSent);
  await page.getByLabel("6 digit code").fill(latestCode(FAKE_BOOKING_MEMBER.email));
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => url.pathname === "/members");
}

test("a visitor sees the board with names only by consent, Guest for a guest, and a member login link; no Book buttons", async ({ page }) => {
  await page.goto(PAGE);
  const board = page.getByTestId("role-board");
  await expect(board).toContainText("Members book roles here on the club website.");
  await expect(row(page, "Toastmaster of the Day")).toContainText(SEED_T360.linked.name);
  await expect(row(page, "Evaluator 1")).toContainText("Booked");
  await expect(row(page, "Grammarian")).toContainText("Guest");
  await expect(row(page, "Prepared Speaker 3")).toContainText("Open");
  await expect(board.getByRole("link", { name: "Member login to book" })).toHaveAttribute("href", "/members/login");
  await expect(board.getByRole("button", { name: "Book" })).toHaveCount(0);
  const html = await (await page.request.get(PAGE)).text();
  expect(html).not.toContain(SEED_BOOKING.hidden.name);
  expect(html).not.toContain("Guest Grammarian Test");
  await expect(board.getByRole("link", { name: "Share open roles on WhatsApp" })).toHaveAttribute("href", /wa\.me|whatsapp/);
});

test("the board fits a 375px phone with no sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(PAGE);
  await expect(page.getByTestId("role-board")).toBeVisible();
  expect(await hasSidewaysScroll(page)).toBe(false);
});

test("scenario 1, 2, 5, 6: a member books a role, adds speech details, sees it in My upcoming roles, then withdraws", async ({ page }) => {
  await memberSignIn(page);
  await expect(page.getByTestId("my-roles")).toContainText("No roles booked on the website yet.");

  await page.goto(PAGE);
  await expect(page.getByRole("link", { name: "Member login to book" })).toHaveCount(0);
  await submit(page, row(page, "Prepared Speaker 3").getByRole("button", { name: "Book" }));
  await expect(row(page, "Prepared Speaker 3")).toContainText(`${SEED_BOOKING.member.name} (you)`);
  expect(slotOf("Prepared Speaker 3")?.person_id).toBe(SEED_BOOKING.member.personId);

  // one role per meeting: no Book on Timer, but a Table Topics Speaker slot stays bookable
  await expect(row(page, "Timer").getByRole("button", { name: "Book" })).toHaveCount(0);
  await expect(row(page, "Table Topics Speaker 1").getByRole("button", { name: "Book" })).toHaveCount(1);

  // details: a level out of range is refused in plain words, then a good save
  const own = row(page, "Prepared Speaker 3");
  await own.getByText("Edit details").click();
  await own.getByLabel("Speech title").fill("The Quiet Lake Test");
  await own.getByLabel("Level (1 to 5)").fill("7");
  await submit(page, own.getByRole("button", { name: "Save details" }));
  await expect(own.getByRole("alert").or(own.locator("[aria-invalid=true]")).first()).toBeVisible();
  expect(slotOf("Prepared Speaker 3")?.speech_title ?? null).toBeNull();
  await own.getByLabel("Level (1 to 5)").fill("2");
  await own.getByLabel("Minutes, fewest").fill("5");
  await own.getByLabel("Minutes, most").fill("7");
  await submit(page, own.getByRole("button", { name: "Save details" }));
  await expectNotice(page, MEMBER_MESSAGES.detailsSaved);
  expect(slotOf("Prepared Speaker 3")).toMatchObject({ speech_title: "The Quiet Lake Test", pathways_level: 2, minutes_min: 5, minutes_max: 7 });

  await page.getByRole("link", { name: "My upcoming roles" }).click();
  await page.waitForURL((url) => url.pathname === "/members");
  const mine = page.getByTestId("my-roles");
  await expect(mine).toContainText(`Meeting #${SEED_BOOKING.number}, 10 Jan 2027`);
  await expect(mine).toContainText("Prepared Speaker 3: The Quiet Lake Test");
  await expect(mine.getByRole("link", { name: new RegExp(`Meeting #${SEED_BOOKING.number}`) })).toHaveAttribute("href", PAGE);

  await page.goto(PAGE);
  await submit(page, row(page, "Prepared Speaker 3").getByRole("button", { name: "Withdraw" }));
  await expect(row(page, "Prepared Speaker 3")).toContainText("Open");
  expect(slotOf("Prepared Speaker 3")).toMatchObject({ person_id: null, speech_title: null });
  await expect(row(page, "Timer").getByRole("button", { name: "Book" })).toHaveCount(1);
});

test("admin: a guest put on a role shows as Guest, and switching back to T360 is refused while bookings exist", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto(`/admin/meetings/${SEED_BOOKING.meetingId}`);
  const panel = page.getByTestId("site-roles");
  await expect(panel.getByRole("heading", { name: "Roles booked on the website" })).toBeVisible();
  const timer = panel.getByTestId("site-slot-row").filter({ hasText: "Timer" });
  await timer.getByText("Change").click();
  await timer.getByLabel("Who has this role").selectOption("guest");
  await timer.getByLabel("Guest's name").fill("Timer Guest Test");
  await submit(page, timer.getByRole("button", { name: "Assign" }));
  await expect(timer).toContainText("Guest: Timer Guest Test");
  expect(slotOf("Timer")?.guest_name).toBe("Timer Guest Test");

  await submit(page, panel.getByRole("button", { name: "Switch back to T360" }));
  await expect(panel.getByRole("alert")).toContainText("Roles are booked on the website for this meeting.");

  await page.goto(PAGE);
  await expect(row(page, "Timer")).toContainText("Guest");
  expect(await (await page.request.get(PAGE)).text()).not.toContain("Timer Guest Test");
});
