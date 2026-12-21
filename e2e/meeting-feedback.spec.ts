import { expect, test, type Browser, type Page } from "@playwright/test";
import { FAKE_ADMIN, FAKE_BOOKING_MEMBER, FAKE_PROFILE_MEMBER } from "../src/lib/admin/fake-users";
import { ROOM_MESSAGES } from "../src/lib/feedback/messages";
import { MEMBER_MESSAGES } from "../src/lib/members/messages";
import { FEEDBACK_PORT, FEEDBACK_URL, SEED_ROOM } from "./feedback-seed";
import { expectNotice, hasSidewaysScroll, seriousAxe, signIn, submit } from "./admin-helpers";
import { readStore, TEST_IP_HEADER, uniqueIp, waitForTurnstile } from "./forms-helpers";

/**
 * Meeting feedback and voting on its own server (port 3105, fake store seeded
 * by feedback-seed.ts, clock fixed at 11:00 AM India on Wednesday 2 Dec 2026,
 * an hour after meeting #120 started). Phone width first. The tests run in
 * order on one store: the host opens voting before anyone votes.
 */
test.use({ baseURL: FEEDBACK_URL, viewport: { width: 375, height: 812 } });
test.describe.configure({ mode: "serial" });

const ROOM = `/m/${SEED_ROOM.code}`;
const HOST = `/members/host/${SEED_ROOM.number}`;
const store = () => readStore(FEEDBACK_PORT);
const latestCode = (email: string) => /\b(\d{6})\b/.exec(store().outbox.filter((m) => m.to === email).at(-1)?.text ?? "")?.[1] ?? "";
const meetingRows = <T extends { meeting_id: string }>(rows: T[]) => rows.filter((r) => r.meeting_id === SEED_ROOM.meetingId);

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

/** A fresh guest phone: its own cookies and its own IP. */
async function guestPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ baseURL: FEEDBACK_URL, viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.setExtraHTTPHeaders({ [TEST_IP_HEADER]: uniqueIp() });
  return page;
}

/** The names of the visible primary (filled loyal-blue) buttons and links in the page's main content: one action at a time. */
const primaryActions = (page: Page) =>
  page.locator("main:visible").locator("button:visible, a:visible").evaluateAll((els) =>
    els.filter((el) => getComputedStyle(el).backgroundColor === "rgb(0, 65, 101)").map((el) => (el as HTMLElement).innerText.trim()),
  );

const voteButton = (page: Page, category: string, name: string) => page.getByTestId(`vote-${category}`).getByRole("button", { name: new RegExp(name) });

test("an unknown or expired code shows that the link is not active, and the room is not indexed", async ({ page }) => {
  for (const path of [`/m/${SEED_ROOM.expiredCode}`, "/m/not-a-code", "/m/abcdefabcdefabcd"]) {
    await page.goto(path);
    await expect(page.getByText(ROOM_MESSAGES.notActive)).toBeVisible();
  }
  await page.goto(ROOM);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  const robots = await (await page.request.get("/robots.txt")).text();
  expect(robots).toContain("Disallow: /m/");
});

test("before voting opens a guest sees Voting opens soon; the room passes axe with no sideways scroll", async ({ page }) => {
  await page.goto(ROOM);
  // Check in is the first tab and the one shown before voting opens (meeting-day tools).
  await expect(page.getByRole("tab").first()).toHaveText("Check in");
  await expect(page.getByRole("tab", { name: "Check in" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Vote" }).click();
  await expect(page.getByRole("heading", { name: ROOM_MESSAGES.votingSoon })).toBeVisible();
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await seriousAxe(page)).toEqual([]);
  await page.getByRole("tab", { name: "Feedback slips" }).click();
  await expect(page.getByRole("tabpanel", { name: "Feedback slips" })).toBeVisible();
  expect(await seriousAxe(page)).toEqual([]);
});

test("a member who is not the TMOD is refused on the host page", async ({ page }) => {
  await memberSignIn(page, FAKE_BOOKING_MEMBER.email);
  await expect(page.getByTestId("my-rooms")).toHaveCount(0);
  await page.goto(HOST);
  await expect(page.getByText(ROOM_MESSAGES.notHost)).toBeVisible();
  await expect(page.getByRole("button", { name: "Open voting" })).toHaveCount(0);
});

test("the TMOD finds the host page from My profile, fills the names, passes axe and opens voting", async ({ page }) => {
  await memberSignIn(page, FAKE_PROFILE_MEMBER.email);
  await page.getByTestId("my-rooms").getByRole("link", { name: /run voting/i }).click();
  await page.waitForURL((url) => url.pathname === HOST);
  await expect(page.getByTestId("room-qr").locator("svg")).toBeVisible();
  await expect(page.getByTestId("room-link")).toContainText(ROOM);
  await expect(page.getByTestId("room-whatsapp-text")).toContainText(ROOM);
  await expect(page.getByTestId("voting-status")).toHaveText("not open yet");

  await submit(page, page.getByRole("button", { name: "Fill from roles" }));
  await expectNotice(page, /Added \d+ names from the booked roles\./);
  const names = page.getByTestId("host-candidate");
  for (const name of [SEED_ROOM.speaker.name, SEED_ROOM.speaker2.name, SEED_ROOM.evaluator.name, SEED_ROOM.topicsGuest, SEED_ROOM.timerGuest]) await expect(names.filter({ hasText: name })).toHaveCount(1);
  expect(await hasSidewaysScroll(page)).toBe(false);
  // The refresh after Fill from roles can swap the head under axe: wait for the title first.
  await expect(page).toHaveTitle(/\S/);
  expect(await seriousAxe(page)).toEqual([]);
  expect(await primaryActions(page)).toEqual(["Open voting"]);

  await submit(page, page.getByRole("button", { name: "Open voting" }));
  await expect(page.getByTestId("voting-status")).toHaveText("open");
  expect(await primaryActions(page)).toEqual(["Close voting"]);
  expect(meetingRows(store().meeting_rooms)[0]?.voting_status).toBe("open");
});

test("a guest votes on a phone, then changes the vote; one ballot, one vote in the category", async ({ browser }) => {
  const page = await guestPage(browser);
  await page.goto(ROOM);
  await waitForTurnstile(page);
  await submit(page, voteButton(page, "best_speaker", SEED_ROOM.speaker.name), "tap");
  await expectNotice(page, ROOM_MESSAGES.voted);
  await expect(voteButton(page, "best_speaker", SEED_ROOM.speaker.name)).toHaveAttribute("aria-pressed", "true");
  // The ballot cookie stays on this room's path; no second Turnstile check.
  const cookie = (await page.context().cookies()).find((c) => c.name === "ptc-room-ballot");
  expect(cookie?.path).toBe(ROOM);
  expect(cookie?.httpOnly).toBe(true);
  await page.reload();
  await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveCount(0);
  await submit(page, voteButton(page, "best_speaker", SEED_ROOM.speaker2.name), "tap");
  await expect(voteButton(page, "best_speaker", SEED_ROOM.speaker2.name)).toHaveAttribute("aria-pressed", "true");
  await expect(voteButton(page, "best_speaker", SEED_ROOM.speaker.name)).toHaveAttribute("aria-pressed", "false");
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await seriousAxe(page)).toEqual([]);

  const s = store();
  const guestBallots = meetingRows(s.vote_ballots).filter((b) => b.token_hash !== null);
  expect(guestBallots).toHaveLength(1);
  const votes = s.votes.filter((v) => v.ballot_id === guestBallots[0]!.id);
  expect(votes).toHaveLength(1);
  expect(s.vote_candidates.find((c) => c.id === votes[0]!.candidate_id)?.name).toBe(SEED_ROOM.speaker2.name);
  await page.context().close();
});

test("a signed-in member votes with no Turnstile, and the host sees the results update", async ({ page, browser }) => {
  const host = await (await browser.newContext({ baseURL: FEEDBACK_URL, viewport: { width: 375, height: 812 } })).newPage();
  await memberSignIn(host, FAKE_PROFILE_MEMBER.email);
  await host.goto(HOST);
  const speakers = host.getByTestId("results-best_speaker");
  await expect(speakers).toContainText("(1 vote)");

  await memberSignIn(page, FAKE_BOOKING_MEMBER.email);
  await page.goto(ROOM);
  await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveCount(0);
  await submit(page, voteButton(page, "best_speaker", SEED_ROOM.speaker.name));
  await expectNotice(page, ROOM_MESSAGES.voted);
  expect(meetingRows(store().vote_ballots).filter((b) => b.person_id === SEED_ROOM.speaker.personId)).toHaveLength(1);

  // Polled every 5 seconds: one vote each is a tie.
  await expect(speakers).toContainText("(2 votes)", { timeout: 15_000 });
  await expect(speakers.getByTestId("tie")).toBeVisible();

  await submit(host, host.getByRole("button", { name: "Close voting" }));
  await expect(host.getByTestId("voting-status")).toHaveText("closed");
  // Closed for good: no way to open it again; saving the winners is the one thing left to do.
  await expect(host.getByRole("button", { name: /open voting/i })).toHaveCount(0);
  expect((await primaryActions(host)).every((t) => t.startsWith("Save winner"))).toBe(true);
  await page.goto(ROOM);
  await expect(page.getByRole("heading", { name: ROOM_MESSAGES.votingClosed })).toBeVisible();

  const winner = host.getByLabel("Winner of Best Prepared Speaker");
  await winner.selectOption({ label: `${SEED_ROOM.speaker.name} (1)` });
  await submit(host, host.getByRole("button", { name: "Save winner for Best Prepared Speaker" }));
  await expect(speakers).toContainText(`Saved: ${SEED_ROOM.speaker.name}`);
  expect(meetingRows(store().vote_winners).map((w) => [w.category, w.candidate_name])).toEqual([["best_speaker", SEED_ROOM.speaker.name]]);
  await host.context().close();
});

test("a guest sends a feedback slip, and the speaker reads it on My profile", async ({ page, browser }) => {
  const guest = await guestPage(browser);
  await guest.goto(`${ROOM}?tab=slips`);
  const form = guest.getByRole("form", { name: "Feedback slip" });
  // Speakers from the roles who are members with a login: the second speaker has no login.
  await expect(form.getByLabel("Speaker").locator("option", { hasText: SEED_ROOM.speaker2.name })).toHaveCount(0);
  const value = await form.getByLabel("Speaker").locator("option", { hasText: SEED_ROOM.speaker.name }).getAttribute("value");
  expect(value).not.toBe(SEED_ROOM.speaker.personId);
  await form.getByLabel("Speaker").selectOption({ label: SEED_ROOM.speaker.name });
  await form.getByLabel("What worked well").fill("Clear opening story and good eye contact.");
  await form.getByLabel("One thing to try next time").fill("Pause before the main point.");
  await waitForTurnstile(guest);
  await submit(guest, form.getByRole("button", { name: "Send slip" }), "tap");
  await expectNotice(guest, ROOM_MESSAGES.slipSent);
  expect(meetingRows(store().feedback_slips)).toHaveLength(1);
  await guest.context().close();

  await memberSignIn(page, FAKE_BOOKING_MEMBER.email);
  const mine = page.getByTestId("my-feedback");
  await expect(mine.getByRole("heading", { name: "Feedback on your speeches" })).toBeVisible();
  await expect(mine.getByTestId("feedback-slip")).toContainText("Clear opening story and good eye contact.");
  await expect(mine.getByTestId("feedback-slip")).toContainText("From Anonymous");
});

test("a guest rates the meeting, then changes the rating; one rating is kept", async ({ browser }) => {
  const page = await guestPage(browser);
  await page.goto(`${ROOM}?tab=rate`);
  const form = page.getByRole("form", { name: "Rate the meeting" });
  await form.locator("label").filter({ hasText: "4 stars" }).click();
  await form.getByText("Yes", { exact: true }).click();
  await form.getByLabel("What did you enjoy?").fill("Friendly welcome.");
  await waitForTurnstile(page);
  await submit(page, form.getByRole("button", { name: "Send rating" }), "tap");
  await expectNotice(page, ROOM_MESSAGES.rated);

  await form.locator("label").filter({ hasText: "5 stars" }).click();
  await form.getByText("Yes", { exact: true }).click();
  await submit(page, form.getByRole("button", { name: "Send rating" }), "tap");
  await expectNotice(page, ROOM_MESSAGES.rated);
  const ratings = meetingRows(store().meeting_ratings);
  expect(ratings).toHaveLength(1);
  expect(ratings[0]?.stars).toBe(5);
  expect(ratings[0]?.come_again).toBe("yes");
  await page.context().close();
});

test("an admin sees a meeting's rating summary and deletes a slip", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto(`/admin/feedback?meeting=${SEED_ROOM.past.number}`);
  const summary = page.getByTestId("rating-summary").filter({ hasText: `Meeting #${SEED_ROOM.past.number}` });
  await expect(summary).toContainText("4.0 stars on average from 1 rating");
  await expect(page.getByTestId("rating-row")).toContainText(SEED_ROOM.past.ratingEnjoyed);
  const slip = page.getByTestId("slip-row").filter({ hasText: SEED_ROOM.past.slipText });
  await expect(slip).toHaveCount(1);
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await seriousAxe(page)).toEqual([]);

  // The repo's confirm pattern: open the details, then press the confirm button (no browser dialog).
  await slip.locator("summary", { hasText: "Delete this slip" }).click();
  await submit(page, slip.getByRole("button", { name: /Yes, delete this slip/ }));
  await expect(page.getByTestId("slip-row").filter({ hasText: SEED_ROOM.past.slipText })).toHaveCount(0);
  expect(store().feedback_slips.filter((s) => s.meeting_id === SEED_ROOM.past.meetingId)).toHaveLength(0);
  expect(store().meeting_ratings.filter((r) => r.meeting_id === SEED_ROOM.past.meetingId)).toHaveLength(1);
});
