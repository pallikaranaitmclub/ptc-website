import { expect, test, type Page } from "@playwright/test";
import { FAKE_ADMIN, FAKE_BOOKING_MEMBER, FAKE_PROFILE_MEMBER } from "../src/lib/admin/fake-users";
import { MEMBER_MESSAGES } from "../src/lib/members/messages";
import { expectNotice, hasSidewaysScroll, seriousAxe, signIn, submit } from "./admin-helpers";
import { readStore, waitForTurnstile } from "./forms-helpers";
import { DAY_PORT, DAY_URL, SEED_DAY } from "./meeting-day-seed";

/**
 * Recaps and history on the meeting-day server (port 3106, clock fixed at
 * 11:00 AM India on Wednesday 2 Dec 2026). Meeting #129 (Sunday 29 Nov) is
 * over: Selvi spoke and won Best Prepared Speaker (no profile consent), a
 * guest evaluated and won Best Evaluator, Kumar (consent on) was Grammarian,
 * two members checked in. Phone width first. Invented names only.
 */
test.use({ baseURL: DAY_URL, viewport: { width: 375, height: 812 } });

const PAST = SEED_DAY.past;
const latestCode = (email: string) => /\b(\d{6})\b/.exec(readStore(DAY_PORT).outbox.filter((m) => m.to === email).at(-1)?.text ?? "")?.[1] ?? "";

async function memberSignIn(page: Page, email: string): Promise<void> {
  await page.goto("/members/login");
  await page.getByLabel("Email").fill(email);
  await waitForTurnstile(page);
  await submit(page, page.getByRole("button", { name: "Send me a code" }));
  await expectNotice(page, MEMBER_MESSAGES.codeSent);
  await page.getByLabel("6 digit code").fill(latestCode(email));
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => url.pathname === "/members");
}

test("a past meeting's page shows the recap with names masked by consent", async ({ page }) => {
  await page.goto(`/meetings/${PAST.number}`);
  const recap = page.getByTestId("meeting-recap");
  await expect(recap.getByRole("heading", { name: "At this meeting" })).toBeVisible();
  const winners = recap.getByRole("list", { name: "Winners" });
  await expect(winners.getByRole("listitem").filter({ hasText: "Best Prepared Speaker" })).toContainText("Name not shown");
  await expect(winners.getByRole("listitem").filter({ hasText: "Best Evaluator" })).toContainText("Name not shown");
  await expect(recap).toContainText("2 members");
  await expect(recap).toContainText(PAST.word);
  const roles = recap.getByRole("list", { name: "Who did what" });
  await expect(roles.getByRole("listitem").filter({ hasText: "Grammarian" })).toContainText(PAST.grammarian.name);
  await expect(roles.getByRole("listitem").filter({ hasText: "Evaluator 1" })).toContainText("Guest");
  await expect(roles.getByRole("listitem").filter({ hasText: "Prepared Speaker 1" })).toContainText(PAST.speechTitle);
  const text = await page.locator("main").innerText();
  expect(text).not.toContain(SEED_DAY.speaker.name);
  expect(text).not.toContain(PAST.guestEvaluator);
  expect(text).not.toContain(SEED_DAY.tmod.name);
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await seriousAxe(page)).toEqual([]);
});

test("an upcoming or today's meeting has no recap", async ({ page }) => {
  await page.goto(`/meetings/${SEED_DAY.number}`);
  await expect(page.getByRole("heading", { name: `Meeting #${SEED_DAY.number}` })).toBeVisible();
  await expect(page.getByTestId("meeting-recap")).toHaveCount(0);
});

test("a member sees their own history on My profile", async ({ page }) => {
  await memberSignIn(page, FAKE_BOOKING_MEMBER.email);
  const history = page.getByTestId("history");
  await expect(history.getByRole("heading", { name: "My history" })).toBeVisible();
  // Today's meeting #130 counts too (Selvi speaks there; the meeting-day tests check her in), so the numbers are a range.
  await expect(history.getByTestId("history-summary")).toHaveText(/^[12] meetings? attended, 2 roles, 2 speeches, 1 award$/);
  await expect(history.getByTestId("history-awards")).toContainText("Best Prepared Speaker");
  await expect(history.getByTestId("history-roles")).toContainText(`Prepared Speaker 1: “${PAST.speechTitle}”`);
  await expect(history).toContainText(`${PAST.path}: 1 speech, up to Level 2`);
  expect(await hasSidewaysScroll(page)).toBe(false);
});

test("the TMOD copies the WhatsApp recap with full names; the LinkedIn one keeps names private", async ({ page }) => {
  await memberSignIn(page, FAKE_PROFILE_MEMBER.email);
  await page.goto(`/members/host/${PAST.number}`);
  const panel = page.getByTestId("recap-share");
  await expect(panel.getByRole("heading", { name: "Share the recap" })).toBeVisible();
  const whatsapp = panel.getByTestId("recap-whatsapp-text");
  await expect(whatsapp).toContainText(`Best Prepared Speaker: ${SEED_DAY.speaker.name}`);
  await expect(whatsapp).toContainText(`Best Evaluator: ${PAST.guestEvaluator}`);
  await expect(whatsapp).toContainText(`Word of the day: ${PAST.word}`);
  await expect(whatsapp).toContainText(`/meetings/${PAST.number}`);
  const linkedin = panel.getByTestId("recap-linkedin-text");
  await expect(linkedin).not.toContainText(SEED_DAY.speaker.name);
  await expect(linkedin).not.toContainText(PAST.guestEvaluator);
  await expect(linkedin).toContainText(`Grammarian: ${PAST.grammarian.name}`);
  await expect(panel.getByRole("button", { name: "Copy WhatsApp recap" })).toBeVisible();
  expect(await hasSidewaysScroll(page)).toBe(false);
});

test("an admin sees a person's club history", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto(`/admin/people/${SEED_DAY.speaker.personId}`);
  const history = page.getByTestId("history");
  await expect(history.getByRole("heading", { name: "Club history" })).toBeVisible();
  await expect(history.getByTestId("history-summary")).toHaveText(/^[12] meetings? attended, 2 roles, 2 speeches, 1 award$/);
  await expect(history.getByTestId("history-roles")).toContainText(`Meeting #${PAST.number}`);
});
