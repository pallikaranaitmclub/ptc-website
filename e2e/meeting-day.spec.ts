import { expect, test, type Browser, type Page } from "@playwright/test";
import { FAKE_BOOKING_MEMBER, FAKE_HELPER, FAKE_MEMBER, FAKE_PROFILE_MEMBER } from "../src/lib/admin/fake-users";
import { MEMBER_MESSAGES } from "../src/lib/members/messages";
import { DAY_MESSAGES } from "../src/lib/meeting-day/messages";
import { expectNotice, hasSidewaysScroll, seriousAxe, submit } from "./admin-helpers";
import { readStore, TEST_IP_HEADER, uniqueIp, waitForTurnstile } from "./forms-helpers";
import { DAY_PORT, DAY_URL, SEED_DAY } from "./meeting-day-seed";

/**
 * Meeting-day tools on their own server (port 3106, fake store seeded by
 * meeting-day-seed.ts, clock fixed at 11:00 AM India on Wednesday 2 Dec 2026,
 * an hour after meeting #130 started). Phone width first. The tests run in
 * order on one store.
 */
test.use({ baseURL: DAY_URL, viewport: { width: 375, height: 812 }, permissions: ["clipboard-read", "clipboard-write"] });
test.describe.configure({ mode: "serial" });

const ROOM = `/m/${SEED_DAY.code}`;
const HOST = `/members/host/${SEED_DAY.number}`;
const TIMER = `/members/meeting/${SEED_DAY.number}/timer`;
const AH = `/members/meeting/${SEED_DAY.number}/ah-counter`;
const GRAM = `/members/meeting/${SEED_DAY.number}/grammarian`;
const store = () => readStore(DAY_PORT);
const latestCode = (email: string) => /\b(\d{6})\b/.exec(store().outbox.filter((m) => m.to === email).at(-1)?.text ?? "")?.[1] ?? "";
const meetingRows = <T extends { meeting_id: string }>(rows: T[]) => rows.filter((r) => r.meeting_id === SEED_DAY.meetingId);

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
  const context = await browser.newContext({ baseURL: DAY_URL, viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.setExtraHTTPHeaders({ [TEST_IP_HEADER]: uniqueIp() });
  return page;
}

const timerRow = (page: Page, name: string) => page.getByTestId("timer-row").filter({ hasText: name });
const ahRow = (page: Page, name: string) => page.getByTestId("ah-row").filter({ hasText: name });

test("the room opens on Check in, and a member checks in with one tap", async ({ page }) => {
  await memberSignIn(page, FAKE_BOOKING_MEMBER.email);
  await page.goto(ROOM);
  await expect(page.getByRole("tab").first()).toHaveText("Check in");
  await expect(page.getByRole("tab", { name: "Check in" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveCount(0);
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await seriousAxe(page)).toEqual([]);

  await submit(page, page.getByRole("button", { name: "I'm here" }), "click");
  await expect(page.getByTestId("checked-in")).toHaveText("Checked in at 11:00 AM");
  await page.reload();
  await expect(page.getByTestId("checked-in")).toHaveText("Checked in at 11:00 AM");
  expect(meetingRows(store().meeting_attendance).map((a) => [a.person_id, a.how])).toEqual([[SEED_DAY.speaker.personId, "self"]]);
});

test("a registered guest and a new guest check in with the /visit consent words", async ({ browser }) => {
  const visit = await guestPage(browser);
  await visit.goto("/visit");
  const visitConsent = (await visit.locator('label[for="visit-consent"]').innerText()).trim();
  const visitOptIn = (await visit.locator('label[for="visit-optin"]').innerText()).trim();
  await visit.context().close();

  const guest = await guestPage(browser);
  await guest.goto(ROOM);
  const form = guest.getByRole("form", { name: "Guest check-in" });
  expect((await guest.locator('label[for="checkin-consent"]').innerText()).trim()).toBe(visitConsent);
  expect((await guest.locator('label[for="checkin-optin"]').innerText()).trim()).toBe(visitOptIn);
  await expect(guest.locator("#checkin-optin")).not.toBeChecked();
  expect(await hasSidewaysScroll(guest)).toBe(false);
  expect(await seriousAxe(guest)).toEqual([]);

  // Without consent: refused, nothing saved.
  await form.getByLabel("Full name").fill(SEED_DAY.registered.name);
  await form.getByLabel("Mobile number").fill("98765 43001");
  await waitForTurnstile(guest);
  await submit(guest, form.getByRole("button", { name: "Check in" }));
  await expect(guest.getByText(DAY_MESSAGES.consent).first()).toBeVisible();
  expect(meetingRows(store().meeting_guest_checkins)).toHaveLength(0);

  await guest.locator("#checkin-consent").check();
  await waitForTurnstile(guest);
  await submit(guest, form.getByRole("button", { name: "Check in" }));
  await expectNotice(guest, "Welcome, Priya. You're checked in. Thank you for registering.");
  const reg = store().guest_registrations.find((g) => g.id === SEED_DAY.registered.id);
  expect(reg?.stage).toBe("came");
  expect(reg?.came_on).toBe("2026-12-02");
  await guest.context().close();

  const walkIn = await guestPage(browser);
  await walkIn.goto(ROOM);
  const f = walkIn.getByRole("form", { name: "Guest check-in" });
  await f.getByLabel("Full name").fill("Kavin Walkindaytest");
  await f.getByLabel("Mobile number").fill("+91 98765 43002");
  await f.getByLabel("How did you hear about us?").selectOption("A friend or member");
  await walkIn.locator("#checkin-consent").check();
  await waitForTurnstile(walkIn);
  await submit(walkIn, f.getByRole("button", { name: "Check in" }));
  await expectNotice(walkIn, "Welcome, Kavin. You're checked in. Enjoy the meeting.");
  const added = store().guest_registrations.find((g) => g.full_name === "Kavin Walkindaytest");
  expect(added).toMatchObject({ visit_date: "2026-12-02", stage: "came", heard_from: "A friend or member", email: null });
  expect(meetingRows(store().meeting_guest_checkins)).toHaveLength(2);
  await walkIn.context().close();
});

test("the TMOD sees the attendance, marks a member present and finds the Timer's and Ah-Counter's screens", async ({ page }) => {
  await memberSignIn(page, FAKE_PROFILE_MEMBER.email);
  await page.goto(HOST);
  const panel = page.getByTestId("attendance");
  await expect(panel.getByTestId("attendance-counts")).toHaveText("1 member, 2 guests");
  await expect(panel.getByTestId("members-in")).toContainText(SEED_DAY.speaker.name);
  await expect(panel.getByTestId("guests-in")).toContainText("Priya");
  await expect(panel.getByTestId("guests-in")).not.toContainText("Registereddaytest");
  expect(await hasSidewaysScroll(page)).toBe(false);
  await expect(page).toHaveTitle(/\S/);
  expect(await seriousAxe(page)).toEqual([]);

  await submit(page, panel.getByRole("button", { name: `Mark present for ${SEED_DAY.evaluator.name}` }));
  await expect(panel.getByTestId("members-in")).toContainText(SEED_DAY.evaluator.name);
  await expect(panel.getByTestId("attendance-counts")).toHaveText("2 members, 2 guests");
  expect(meetingRows(store().meeting_attendance).find((a) => a.person_id === SEED_DAY.evaluator.personId)?.how).toBe("host");
  // Only an admin can take someone off.
  await expect(panel.getByRole("button", { name: /Take off/ })).toHaveCount(0);

  await expect(page.getByRole("link", { name: "Timer's screen" })).toHaveAttribute("href", TIMER);
  await expect(page.getByRole("link", { name: "Ah-Counter's screen" })).toHaveAttribute("href", AH);
  await expect(page.getByRole("link", { name: "Grammarian's screen" })).toHaveAttribute("href", GRAM);
});

test("a member with no role on the meeting is refused on the Timer's and Ah-Counter's screens", async ({ page }) => {
  await memberSignIn(page, FAKE_BOOKING_MEMBER.email);
  await expect(page.getByTestId("my-tools")).toHaveCount(0);
  for (const path of [TIMER, AH, GRAM]) {
    await page.goto(path);
    await expect(page.getByText(DAY_MESSAGES.notMeetingRole)).toBeVisible();
    await expect(page.getByRole("button", { name: "Start" })).toHaveCount(0);
    await expect(page.getByTestId("ah-row")).toHaveCount(0);
    await expect(page.getByTestId("grammar-row")).toHaveCount(0);
  }
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});

test("the Timer times a speech with the stopwatch, types a time, adds a row and copies the report", async ({ page }) => {
  await memberSignIn(page, FAKE_MEMBER.email);
  await page.clock.install();
  await page.getByTestId("my-tools").getByRole("link", { name: /Timer of #130/ }).click();
  await page.waitForURL((url) => url.pathname === TIMER);
  for (const name of [SEED_DAY.speaker.name, SEED_DAY.evaluator.name, SEED_DAY.topicsGuest]) await expect(timerRow(page, name)).toHaveCount(1);
  await expect(timerRow(page, SEED_DAY.speaker.name).getByTestId("timer-limits")).toHaveText("Green 5:00, yellow 6:00, red 7:00");
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await seriousAxe(page)).toEqual([]);

  await timerRow(page, SEED_DAY.speaker.name).getByRole("button", { name: "Start" }).click();
  const watch = page.getByTestId("stopwatch");
  await expect(watch).toHaveAttribute("data-colour", "none");
  await page.clock.fastForward("05:05");
  await expect(watch).toHaveAttribute("data-colour", "green");
  await expect(watch).toContainText("Green");
  await page.clock.fastForward("01:00");
  await expect(watch).toHaveAttribute("data-colour", "yellow");
  await page.clock.fastForward("01:35");
  await expect(watch).toHaveAttribute("data-colour", "red");
  await expect(page.getByTestId("stopwatch-time")).toHaveText(/^7:4\d$/);
  await submit(page, watch.getByRole("button", { name: "Stop" }));
  await expect(timerRow(page, SEED_DAY.speaker.name).getByTestId("timer-result")).toHaveText(/^7:4\d: Over$/);

  // A typed time for the evaluator: 2:45 is within 2:00 to 3:00.
  const ev = timerRow(page, SEED_DAY.evaluator.name);
  await ev.getByLabel("Time (m:ss)").fill("2:45");
  await submit(page, ev.getByRole("button", { name: "Save time" }));
  await expect(ev.getByTestId("timer-result")).toHaveText("2:45: Within");

  await page.getByLabel("Name", { exact: true }).fill("Floor Topicsdaytest");
  await submit(page, page.getByRole("button", { name: "Add row" }));
  const added = timerRow(page, "Floor Topicsdaytest");
  await expect(added).toContainText("Table Topics");
  await added.getByLabel("Time (m:ss)").fill("0:20");
  await submit(page, added.getByRole("button", { name: "Save time" }));
  await expect(added.getByTestId("timer-result")).toHaveText("0:20: Under");

  const report = page.getByTestId("timer-report-text");
  await expect(report).toContainText("Timer's report, Meeting #130");
  await expect(report).toContainText(/Selvi Speakerdaytest \(Prepared speech\): 7:4\d, Over/);
  await expect(report).toContainText("Eswar Evaldaytest (Evaluator): 2:45, Within");
  await page.getByRole("button", { name: "Copy for WhatsApp" }).click();
  await expect(page.getByText("Copied.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Floor Topicsdaytest (Table Topics): 0:20, Under");

  const entries = meetingRows(store().timer_entries);
  expect(entries.find((e) => e.person_id === SEED_DAY.speaker.personId)).toMatchObject({ kind: "speech", green_seconds: 300, red_seconds: 420 });
  expect(entries.find((e) => e.name === "Floor Topicsdaytest")).toMatchObject({ added_by_timer: true, duration_seconds: 20 });
});

test("the Ah-Counter counts filler words; every tap is saved", async ({ page }) => {
  await memberSignIn(page, FAKE_HELPER.email);
  await page.getByTestId("my-tools").getByRole("link", { name: /Ah-Counter of #130/ }).click();
  await page.waitForURL((url) => url.pathname === AH);
  for (const name of [SEED_DAY.tmod.name, SEED_DAY.speaker.name, SEED_DAY.evaluator.name, SEED_DAY.timer.name, SEED_DAY.ah.name, SEED_DAY.topicsGuest]) {
    await expect(ahRow(page, name)).toHaveCount(1);
  }
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await seriousAxe(page)).toEqual([]);

  const row = ahRow(page, SEED_DAY.speaker.name);
  const plusUm = row.getByRole("button", { name: /^\+ Um\b/ });
  await submit(page, plusUm);
  await submit(page, plusUm);
  await submit(page, plusUm);
  await submit(page, row.getByRole("button", { name: /^\+ Ah\b/ }));
  await submit(page, row.getByRole("button", { name: `Take one Um off for ${SEED_DAY.speaker.name}` }));
  await expect(row.getByTestId("count-um")).toHaveText("2");
  await expect(row.getByTestId("ah-total")).toHaveText("Total 3");

  await page.reload();
  await expect(ahRow(page, SEED_DAY.speaker.name).getByTestId("count-um")).toHaveText("2");
  await expect(page.getByTestId("ah-report-text")).toContainText("Selvi Speakerdaytest: 3 (Ah 1, Um 2)");
  await expect(page.getByTestId("ah-report-text")).toContainText("Club total: 3");
  expect(meetingRows(store().ah_counter_entries).find((e) => e.person_id === SEED_DAY.speaker.personId)).toMatchObject({ ah_count: 1, um_count: 2 });
});

const grammarRow = (page: Page, name: string) => page.getByTestId("grammar-row").filter({ hasText: name });

test("the Grammarian saves the word of the day, counts its uses, writes notes and copies the report", async ({ page }) => {
  await memberSignIn(page, FAKE_HELPER.email);
  await page.getByTestId("my-tools").getByRole("link", { name: /Grammarian of #130/ }).click();
  await page.waitForURL((url) => url.pathname === GRAM);
  for (const name of [SEED_DAY.tmod.name, SEED_DAY.speaker.name, SEED_DAY.evaluator.name, SEED_DAY.timer.name, SEED_DAY.ah.name, SEED_DAY.topicsGuest]) {
    await expect(grammarRow(page, name)).toHaveCount(1);
  }
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await seriousAxe(page)).toEqual([]);

  // The word comes from the booking; add the meaning and an example.
  const word = page.getByTestId("word-card");
  await expect(word.getByLabel("Word")).toHaveValue("Immerse");
  await word.getByLabel("Meaning").fill("To involve deeply");
  await word.getByLabel("Example sentence").fill("She immersed herself in the book.");
  await submit(page, word.getByRole("button", { name: "Save word" }));
  await expectNotice(page, "Word of the day saved.");

  const row = grammarRow(page, SEED_DAY.speaker.name);
  const plus = row.getByRole("button", { name: new RegExp(`^\\+ Used the word for ${SEED_DAY.speaker.name}`) });
  await submit(page, plus);
  await submit(page, plus);
  await submit(page, plus);
  await submit(page, row.getByRole("button", { name: `Take one use of the word off for ${SEED_DAY.speaker.name}` }));
  await expect(row.getByTestId("word-uses")).toHaveText("Used 2 times");
  await row.getByLabel("Good use of language").fill("Vivid opening line");
  await row.getByLabel("To improve").fill("Fewer long sentences");
  await submit(page, row.getByRole("button", { name: `Save notes for ${SEED_DAY.speaker.name}` }));
  await expect(row.getByRole("status")).toHaveText(DAY_MESSAGES.saved);

  await page.getByRole("textbox", { name: "Name" }).fill("Floor Grammardaytest");
  await submit(page, page.getByRole("button", { name: "Add speaker" }));
  await expect(grammarRow(page, "Floor Grammardaytest")).toHaveCount(1);

  await page.reload();
  await expect(grammarRow(page, SEED_DAY.speaker.name).getByTestId("word-uses")).toHaveText("Used 2 times");
  await expect(grammarRow(page, SEED_DAY.speaker.name).getByLabel("Good use of language")).toHaveValue("Vivid opening line");
  const report = page.getByTestId("grammar-report-text");
  await expect(report).toContainText("Word of the day: Immerse");
  await expect(report).toContainText("Meaning: To involve deeply");
  await expect(report).toContainText(`${SEED_DAY.speaker.name}: 2 times`);
  await expect(report).toContainText(`${SEED_DAY.speaker.name}: Fewer long sentences`);
  await page.getByRole("button", { name: "Copy for WhatsApp" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Grammarian's report, Meeting #130");
  expect(store().grammarian_words.find((w) => w.meeting_id === SEED_DAY.meetingId)).toMatchObject({ word: "Immerse", meaning: "To involve deeply" });
  expect(meetingRows(store().grammarian_entries).find((e) => e.person_id === SEED_DAY.speaker.personId)).toMatchObject({ word_uses: 2, good_use: "Vivid opening line" });
});

test("the speaker sees their stats on My profile, and times play no part in the live results", async ({ page, browser }) => {
  await memberSignIn(page, FAKE_BOOKING_MEMBER.email);
  const stats = page.getByTestId("my-stats");
  await expect(stats).toContainText("Meeting #130");
  await expect(stats).toContainText(/Prepared speech: 7:4\d, Over/);
  await expect(stats).toContainText("Filler words: 3 (Ah 1, Um 2)");
  const grammar = page.getByTestId("my-grammar");
  await expect(grammar).toContainText('Word of the day "Immerse": used 2 times');
  await expect(grammar).toContainText("Good use: Vivid opening line");
  await expect(grammar).toContainText("To improve: Fewer long sentences");

  const host = await (await browser.newContext({ baseURL: DAY_URL, viewport: { width: 375, height: 812 } })).newPage();
  await memberSignIn(host, FAKE_PROFILE_MEMBER.email);
  await host.goto(HOST);
  await submit(host, host.getByRole("button", { name: "Fill from roles" }));
  await submit(host, host.getByRole("button", { name: "Open voting" }));
  const speakers = host.getByTestId("results-best_speaker");
  // Over time, still a candidate with no tag: times play no part in voting.
  await expect(speakers.getByRole("listitem").filter({ hasText: SEED_DAY.speaker.name })).toBeVisible();
  await expect(host.getByText("Not in time")).toHaveCount(0);
  await host.context().close();

  await page.goto(ROOM);
  await expect(page.getByRole("tab", { name: "Vote" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("vote-best_speaker").getByRole("button", { name: new RegExp(SEED_DAY.speaker.name) })).toBeVisible();
  await expect(page.getByText("Not in time")).toHaveCount(0);
});
