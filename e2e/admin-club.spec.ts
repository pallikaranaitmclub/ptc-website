import { expect, test, type Page } from "@playwright/test";
import { FAKE_ADMIN } from "../src/lib/admin/fake-users";
import { ADMIN_URL, SEED_PAST_MEETING, SEED_SHOWN } from "./admin-seed";
import { expectNotice, hasSidewaysScroll, seriousAxe, signIn, submit } from "./admin-helpers";
import { readStore } from "./forms-helpers";

/**
 * W3: on the admin server (its own fake store), each club save shows on the
 * right public page at once: an award added on a meeting's screen, a
 * milestone, a FAQ, a testimonial and an ExCom officer. They run in order.
 */
test.use({ baseURL: ADMIN_URL });
test.describe.configure({ mode: "serial" });

const store = () => readStore(3104);

async function publicText(page: Page, path: string): Promise<string> {
  return (await (await page.request.get(path)).text()).replace(/\s+/g, " ");
}

test("A1 an award added on a meeting's screen shows on the Wall of Fame and the meeting's page", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto(`/admin/meetings/${SEED_PAST_MEETING.id}`);
  const form = page.getByRole("form", { name: "Add an award" });
  await form.getByRole("radio", { name: "Meeting award" }).check();
  await form.getByLabel("Award", { exact: true }).fill("Best Table Topics Speaker");
  await form.getByLabel("Who won it").selectOption({ label: SEED_SHOWN.name });
  await submit(page, form.getByRole("button", { name: "Add this award" }));
  await expectNotice(page, "Award saved");
  await expect(page.getByTestId("meeting-award-row")).toContainText(`Best Table Topics Speaker: ${SEED_SHOWN.name}`);
  const saved = store().awards.find((a) => a.title === "Best Table Topics Speaker");
  expect(saved).toMatchObject({ meeting_id: SEED_PAST_MEETING.id, awarded_on: "2026-11-29", published: true, category: "meeting_award" });

  await expect.poll(() => publicText(page, "/wall-of-fame")).toContain("Best Table Topics Speaker");
  expect(await publicText(page, "/wall-of-fame")).toContain(SEED_SHOWN.name);
  const recap = await publicText(page, `/meetings/${SEED_PAST_MEETING.number}`);
  expect(recap).toContain("Best Table Topics Speaker");
  expect(recap).toContain(SEED_SHOWN.name);
});

test("the meeting's award makes its winners flyer", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page, FAKE_ADMIN);
  await page.goto(`/admin/meetings/${SEED_PAST_MEETING.id}`);
  await page.getByTestId("meeting-winners").click();
  await expect(page.getByTestId("flyer-picture")).toBeVisible();
  await expect(page.getByTestId("flyer-caption")).toContainText(`Best Table Topics Speaker: *${SEED_SHOWN.name}*`);
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download flyer" }).click()]);
  expect(file.suggestedFilename()).toBe(`meeting-${SEED_PAST_MEETING.number}-winners.png`);
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await seriousAxe(page)).toEqual([]);
  await page.screenshot({ path: "test-results/winners-admin.png", fullPage: true });
  await page.goto("/admin/meetings");
  await expect(page.getByRole("link", { name: `Winners flyer for Meeting #${SEED_PAST_MEETING.number}` })).toBeVisible();
});

test("A6 the awards list filters by kind and an award can be edited", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/awards?type=pathways");
  await expect(page.getByTestId("award-row")).toHaveCount(1);
  await expect(page.getByTestId("award-row")).toContainText("Seed Pathways Test");
  await page.getByTestId("award-row").getByRole("link").click();
  await page.getByRole("checkbox", { name: "Show on the website" }).check();
  await submit(page, page.getByRole("button", { name: "Save changes" }));
  await expectNotice(page, "Saved");
  await expect.poll(() => publicText(page, "/wall-of-fame?type=pathways")).toContain("Seed Pathways Test");
});

test("A2 a milestone shows on the journey, linked to its meeting", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/journey");
  await page.getByRole("link", { name: "Add a milestone" }).first().click();
  await page.getByLabel("Date", { exact: true }).fill("2026-11-29");
  await page.getByLabel("Title", { exact: true }).fill("Test milestone from the admin");
  await page.getByLabel(/What happened/).fill("A short test story.");
  await page.getByLabel(/Meeting number/).fill(String(SEED_PAST_MEETING.number));
  await submit(page, page.getByRole("button", { name: "Add this milestone" }));
  await expectNotice(page, "Saved");
  await expect.poll(() => publicText(page, "/journey")).toContain("Test milestone from the admin");
  const html = await (await page.request.get("/journey")).text();
  expect(html).toContain(`href="/meetings/${SEED_PAST_MEETING.number}"`);
});

test("A3 a FAQ shows on New to Toastmasters, in its JSON-LD, and can be moved", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  for (const [q, a] of [
    ["Is there parking nearby?", "Test answer about parking."],
    ["Can children come?", "Test answer about children."],
  ]) {
    await page.goto("/admin/faqs/new");
    await page.getByLabel("Question", { exact: true }).fill(q);
    await page.getByLabel("Answer", { exact: true }).fill(a);
    await submit(page, page.getByRole("button", { name: "Add this question" }));
    await expectNotice(page, "Saved");
  }
  await expect.poll(() => publicText(page, "/new-to-toastmasters")).toContain("Test answer about parking.");
  await page.goto("/admin/faqs");
  const row = page.getByTestId("faq-row").filter({ hasText: "Can children come?" });
  await submit(page, row.getByRole("button", { name: /Move up/ }));
  await expect.poll(async () => store().faqs.find((f) => f.question === "Can children come?")?.sort_order).toBe(1);
  const html = await (await page.request.get("/new-to-toastmasters")).text();
  expect(html.indexOf("Can children come?")).toBeLessThan(html.indexOf("Is there parking nearby?"));
  expect(html).not.toContain("Seed draft question?");
  expect(html).toContain('"@type":"Question","name":"Can children come?"');
});

test("A4 a testimonial shows only after the consent switch is on", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/testimonials/new");
  await page.getByLabel("Whose words").selectOption({ label: SEED_SHOWN.name });
  await page.getByLabel("Their words").fill("Test words from the admin screen.");
  await submit(page, page.getByRole("button", { name: "Add this quote" }));
  await expectNotice(page, "Saved");
  expect(await publicText(page, "/testimonials")).not.toContain("Test words from the admin screen.");
  await page.getByRole("checkbox", { name: "They said yes to this quote" }).check();
  await submit(page, page.getByRole("button", { name: "Save changes" }));
  await expectNotice(page, "Saved");
  await expect.poll(() => publicText(page, "/testimonials")).toContain("Test words from the admin screen.");
  // The home teaser reads the same source. Another spec may be regenerating "/" at the same moment, so poll.
  await expect.poll(() => publicText(page, "/"), { timeout: 15_000 }).toContain("Test words from the admin screen.");
});

test("A5 an ExCom officer shows on Our ExCom", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/excom");
  await expect(page.getByText(/Phone, email and photo follow each person/)).toBeVisible();
  await page.getByRole("link", { name: "Add an officer" }).first().click();
  await page.getByLabel("Term", { exact: true }).fill("2026-27");
  await page.getByLabel("Role", { exact: true }).selectOption("Vice President Public Relations");
  await page.getByLabel("Who", { exact: true }).selectOption({ label: SEED_SHOWN.name });
  await submit(page, page.getByRole("button", { name: "Add this officer" }));
  await expectNotice(page, "Saved");
  await expect.poll(() => publicText(page, "/excom")).toContain("Vice President Public Relations");
  expect(await publicText(page, "/excom")).toContain(SEED_SHOWN.name);
});

test("a wrong form is explained in plain words and saves nothing", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/excom/new");
  await page.getByLabel("Term", { exact: true }).fill("2026");
  await submit(page, page.getByRole("button", { name: "Add this officer" }));
  await expect(page.getByText("Write the term like 2026-27, or 2027-01 for a term that starts in January 2027.")).toBeVisible();
  await expect(page.getByText("Choose the role from the list.")).toBeVisible();
  expect(store().officer_terms.filter((o) => o.term_label === "2026")).toEqual([]);
});
