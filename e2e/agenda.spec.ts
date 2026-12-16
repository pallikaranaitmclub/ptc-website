import { expect, test, type Page } from "@playwright/test";
import { FAKE_ADMIN } from "../src/lib/admin/fake-users";
import { ADMIN_URL, SEED_AGENDA } from "./admin-seed";
import { expectNotice, hasSidewaysScroll, seriousAxe, signIn, submit } from "./admin-helpers";
import { readStore } from "./forms-helpers";

/**
 * Meeting agenda from booked roles on the admin server (port 3104, fake store
 * seeded by admin-seed.ts, clock fixed at 11:00 AM India on Wednesday 2 Dec
 * 2026). Meeting #97 is booked on the website and starts at 3:45 PM India
 * time; its Prepared Speaker 1 does not show on the website, its Evaluator 1
 * does, and the Educational Speaker is open. Meeting #104 is booked in T360.
 * The tests run in order on one store.
 */
test.use({ baseURL: ADMIN_URL });
test.describe.configure({ mode: "serial" });

const AGENDA = `/meetings/${SEED_AGENDA.number}/agenda`;
const item = (page: Page, key: string) => page.getByTestId("agenda-item").and(page.locator(`[data-key="${key}"]`));
const segment = (page: Page, key: string) => page.getByTestId("agenda-segment").and(page.locator(`[data-key="${key}"]`));
const plan = () => readStore(3104).meetings.find((m) => m.id === SEED_AGENDA.meetingId)?.agenda_plan ?? null;

test.describe("the public agenda at 375px", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("scenarios 1, 3, 4, 5: times from the start, the speech with its evaluator, Educational hidden, Member for a hidden name", async ({ page }) => {
    await page.goto(AGENDA);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Meeting #${SEED_AGENDA.number} agenda`);
    await expect(item(page, "meet_greet")).toContainText("3:45 PM to 4:00 PM");
    await expect(item(page, "call_to_order")).toContainText("4:00 PM to 4:05 PM");
    await expect(item(page, "call_to_order")).toContainText("Sergeant at Arms: Open");
    await expect(item(page, "educational")).toHaveCount(0);
    const speech = item(page, "prepared_speeches").getByTestId("agenda-speech");
    await expect(speech).toContainText("Member (Prepared Speaker 1)");
    await expect(speech).toContainText(SEED_AGENDA.speech.title);
    await expect(speech).toContainText(`${SEED_AGENDA.speech.path}, Level ${SEED_AGENDA.speech.level}`);
    await expect(speech).toContainText(SEED_AGENDA.speech.project);
    await expect(speech).toContainText("5 to 7 minutes");
    await expect(speech).toContainText(`Evaluator: ${SEED_AGENDA.evaluator.name}`);
    await expect(item(page, "evaluations")).toContainText(`${SEED_AGENDA.evaluator.name} evaluates Member`);
    expect(await (await page.request.get(AGENDA)).text()).not.toContain(SEED_AGENDA.speaker.name);
    expect(await hasSidewaysScroll(page)).toBe(false);
    expect(await seriousAxe(page)).toEqual([]);
  });

  test("prints cleanly: no buttons or invitation, the footer statements stay", async ({ page }) => {
    await page.goto(AGENDA);
    await expect(page.getByRole("button", { name: "Print the agenda" })).toBeVisible();
    await page.emulateMedia({ media: "print" });
    await expect(page.getByRole("button", { name: "Print the agenda" })).toBeHidden();
    await expect(page.getByRole("heading", { name: /^Join us this/ })).toBeHidden();
    await expect(page.getByTestId("agenda")).toBeVisible();
    await expect(page.locator("footer")).toContainText("Toastmasters International");
    const footerColour = await page.locator("footer").evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(footerColour).toBe("rgb(255, 255, 255)");
  });

  test("the meeting page's role board links to the agenda", async ({ page }) => {
    await page.goto(`/meetings/${SEED_AGENDA.number}`);
    await expect(page.getByTestId("role-board").getByRole("link", { name: "See the agenda" })).toHaveAttribute("href", AGENDA);
  });

  test("scenario 6: a T360 meeting has no agenda page and keeps its T360 link; an unknown number is not found", async ({ page }) => {
    expect((await page.request.get("/meetings/104/agenda")).status()).toBe(404);
    expect((await page.request.get("/meetings/99999/agenda")).status()).toBe(404);
    await page.goto("/meetings/104");
    // the T360 meeting's own agenda page (this build's copy of #104 may come from the main test seed)
    await expect(page.getByRole("link", { name: /^Book a role in T360/ })).toHaveAttribute("href", /^https:\/\/app\.t360\.in\/weblogin\/pallikaranai-toastmasters-club\/agenda\//);
    await expect(page.getByRole("link", { name: "See the agenda" })).toHaveCount(0);
  });
});

test("scenarios 2 and 5 for admins: Table Topics at 25 minutes shifts later segments; WhatsApp has full names, LinkedIn only public ones; reset", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page, FAKE_ADMIN);
  await page.goto(`/admin/meetings/${SEED_AGENDA.meetingId}`);
  const editor = page.getByTestId("agenda-editor");
  await expect(editor.getByRole("heading", { name: "Agenda", level: 2 })).toBeVisible();
  await expect(segment(page, "evaluations").getByTestId("agenda-segment-time")).toHaveText("5:15 PM to 5:30 PM");
  await expect(segment(page, "educational").getByTestId("agenda-segment-time")).toHaveText("Not shown: no Educational Speaker or Keynote booked");

  await segment(page, "table_topics").getByLabel("Minutes for Table Topics").fill("25");
  await expect(segment(page, "evaluations").getByTestId("agenda-segment-time")).toHaveText("5:20 PM to 5:35 PM");
  await submit(page, editor.getByRole("button", { name: "Save agenda" }));
  await expectNotice(page, "Agenda saved. The website shows it now.");
  expect(JSON.stringify(plan())).toContain('"key":"table_topics","minutes":25');

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy for WhatsApp" }).click();
  await expect(page.getByTestId("copy-whatsapp").getByRole("status")).toHaveText("Copied. Paste it where you need it.");
  const whatsapp = await page.evaluate(() => navigator.clipboard.readText());
  await page.getByTestId("copy-linkedin").getByText("Show the text").click();
  const linkedin = await page.getByTestId("copy-linkedin").getByRole("textbox").inputValue();
  expect(whatsapp).toContain(`${SEED_AGENDA.speaker.name} (Prepared Speaker 1): ${SEED_AGENDA.speech.title}`);
  expect(whatsapp).toContain("5:20 PM to 5:35 PM *Speech Evaluation*");
  expect(linkedin).toContain(`Member (Prepared Speaker 1): ${SEED_AGENDA.speech.title}`);
  expect(linkedin).not.toContain(SEED_AGENDA.speaker.name);
  expect(await hasSidewaysScroll(page)).toBe(false);

  await page.goto(AGENDA);
  await expect(item(page, "evaluations")).toContainText("5:20 PM to 5:35 PM");

  await page.goto(`/admin/meetings/${SEED_AGENDA.meetingId}`);
  await submit(page, page.getByTestId("agenda-editor").getByRole("button", { name: "Reset to template" }));
  await expectNotice(page, "Back to the template agenda.");
  expect(plan()).toBeNull();
  await expect(segment(page, "evaluations").getByTestId("agenda-segment-time")).toHaveText("5:15 PM to 5:30 PM");
});
