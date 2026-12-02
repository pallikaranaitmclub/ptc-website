import { expect, test, type Page } from "@playwright/test";
import { FAKE_ADMIN, FAKE_HELPER, FAKE_UNCONFIRMED } from "../src/lib/admin/fake-users";
import { ADMIN_URL, SEED_GUESTS, SEED_MESSAGE, SEED_PERSON, SEED_WISHES } from "./admin-seed";
import { expectNotice, signIn, submit, tileCount } from "./admin-helpers";
import { readStore, useUniqueIp, waitForTurnstile } from "./forms-helpers";

/**
 * Admin flows on the admin server (port 3104, its own fake store, clock fixed
 * at Wednesday 2 Dec 2026). They change data, so they run in order.
 */
test.use({ baseURL: ADMIN_URL });
test.describe.configure({ mode: "serial" });

const store = () => readStore(3104);

test("A4 approve shows a wish on /guestbook, reject keeps it hidden, undo works, counts follow", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  const before = await tileCount(page, "pending-wishes");
  await page.getByTestId("pending-wishes").click();
  await expect(page.getByRole("heading", { level: 1, name: "Guestbook" })).toBeVisible();

  const row = (name: string) => page.getByTestId("wish-row").filter({ hasText: name });
  await row(SEED_WISHES.toApprove.name).getByRole("button", { name: /^Approve/ }).click();
  await expectNotice(page, `The wish from ${SEED_WISHES.toApprove.name} is approved`);
  await expect(row(SEED_WISHES.toApprove.name)).toHaveCount(0);

  await row(SEED_WISHES.toReject.name).getByRole("button", { name: /^Reject/ }).click();
  await expectNotice(page, `The wish from ${SEED_WISHES.toReject.name} is rejected`);

  // a wrong tap is undone with one more tap
  await row(SEED_WISHES.toUndo.name).getByRole("button", { name: /^Approve/ }).click();
  await expectNotice(page, `The wish from ${SEED_WISHES.toUndo.name} is approved`);
  await page.getByRole("button", { name: "Undo" }).click();
  await expectNotice(page, "back in the list waiting for approval");
  await expect(row(SEED_WISHES.toUndo.name)).toHaveCount(1);

  const pub = await (await page.request.get("/guestbook")).text();
  expect(pub).toContain(SEED_WISHES.toApprove.message);
  expect(pub).not.toContain(SEED_WISHES.toReject.message);
  expect(pub).not.toContain(SEED_WISHES.toUndo.message);

  await page.goto("/admin");
  expect(await tileCount(page, "pending-wishes")).toBe(before - 2);
  await page.goto("/admin/guestbook?tab=rejected");
  await expect(row(SEED_WISHES.toReject.name)).toHaveCount(1);
});

async function openNewMeeting(page: Page) {
  await page.goto("/admin");
  await page.getByRole("link", { name: "Add a meeting" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Add a meeting" })).toBeVisible();
}

test("A5 add Meeting #105, publish it, see it on the home page, then make it the milestone for /100 and the RSVP", async ({ page, browser }) => {
  await signIn(page, FAKE_ADMIN);
  await openNewMeeting(page);
  await expect(page.getByLabel("Meeting number")).toHaveValue("105");
  await page.getByLabel("Date").fill("2026-12-03");
  await page.getByLabel("Starts at (India time)").fill("16:00");
  await page.getByLabel("Ends at (India time)").fill("18:00");
  await page.getByLabel(/^Theme/).fill("Test Theme Courage");
  const row1 = page.getByRole("group", { name: "Agenda row 1" });
  await row1.getByLabel("Time").fill("4:00 PM");
  await row1.getByLabel("Segment").fill("Opening");
  await row1.getByLabel("Who").fill("Sergeant at Arms");
  await page.getByRole("button", { name: "Add an agenda row" }).click();
  const row2 = page.getByRole("group", { name: "Agenda row 2" });
  await row2.getByLabel("Time").fill("4:10 PM");
  await row2.getByLabel("Segment").fill("Table Topics");
  await row2.getByLabel("Who").fill("Topics Master Test");
  await submit(page, page.getByRole("button", { name: "Publish" }));
  await expectNotice(page, "Saved and published");
  await expect(page.getByRole("heading", { level: 1, name: "Meeting #105" })).toBeVisible();

  // stored in UTC, shown back in India time
  const saved = store().meetings.find((m) => m.number === 105)!;
  expect(saved.starts_at).toBe("2026-12-03T10:30:00.000Z");
  expect(saved.ends_at).toBe("2026-12-03T12:30:00.000Z");
  expect(saved.status).toBe("published");
  expect(saved.agenda).toEqual([
    { time: "4:00 PM", item: "Opening", who: "Sergeant at Arms" },
    { time: "4:10 PM", item: "Table Topics", who: "Topics Master Test" },
  ]);
  await expect(page.getByLabel("Date")).toHaveValue("2026-12-03");
  await expect(page.getByLabel("Starts at (India time)")).toHaveValue("16:00");

  // the home page's next meeting card
  const visitor = await browser.newPage({ baseURL: ADMIN_URL });
  await visitor.goto("/");
  // Let the home page's link prefetches (including /100) finish before the next save.
  await visitor.waitForLoadState("networkidle");
  const main = (await visitor.getByRole("main").innerText()).replace(/\s+/g, " ");
  expect(main).toContain("Meeting #105");
  expect(main).toContain("Test Theme Courage");
  expect(main).toMatch(/3 December 2026/);

  // make it the milestone meeting
  await page.getByRole("radio", { name: /100th Milestone Meeting/ }).check();
  await submit(page, page.getByRole("button", { name: "Save changes" }));
  await expect.poll(() => store().meetings.find((m) => m.number === 105)?.kind).toBe("milestone");
  await expectNotice(page, "Saved and published");

  await visitor.setViewportSize({ width: 375, height: 812 });
  await useUniqueIp(visitor);
  await visitor.goto("/100");
  const hundred = (await visitor.getByRole("main").innerText()).replace(/\s+/g, " ");
  // The page keeps its approved name; the meeting number shows in the RSVP below.
  expect(hundred).toMatch(/3 December 2026/);
  expect(hundred).toContain("Test Theme Courage");
  expect(hundred).toContain("Table Topics");
  expect(hundred).toContain("Topics Master Test");

  // the RSVP goes to meeting #105
  const form = visitor.getByRole("form", { name: "RSVP" });
  await form.getByLabel("Full name").fill("Rsvp Admin Test");
  await form.getByLabel(/Mobile number/).fill("90000 00099");
  await form.getByRole("radio", { name: "Guest" }).check();
  await form.getByLabel(/Number attending/).selectOption("2");
  await form.getByRole("checkbox", { name: /I agree that the club may contact me/ }).check();
  await waitForTurnstile(visitor);
  await form.getByRole("button", { name: "Send my RSVP" }).click();
  await expect(visitor.getByRole("heading", { name: /Thank you|thank you/ }).first()).toBeVisible();
  const rsvp = store().rsvps.find((r) => r.full_name === "Rsvp Admin Test");
  expect(rsvp?.meeting_id).toBe(saved.id);
  await visitor.close();

  // the dashboard counts RSVPs for the next milestone meeting
  await page.goto("/admin");
  await expect(page.getByTestId("milestone-rsvps")).toContainText("2 people coming");
  await expect(page.getByTestId("milestone-rsvps")).toContainText("Meeting #105");
});

test("A6 a phone reaches /100 only after Show their phone number is switched on", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/people");
  await page.getByRole("link", { name: SEED_PERSON.name }).click();
  await page.getByRole("checkbox", { name: "Show this person on the website" }).check();
  await submit(page, page.getByRole("button", { name: "Save changes" }));
  await expectNotice(page, "Saved");

  // make them a chief guest of Meeting #105 (the milestone meeting now)
  await page.goto("/admin/meetings");
  await page.getByRole("link", { name: /Meeting #105/ }).click();
  await page.getByRole("button", { name: "Add a chief guest" }).click();
  const guest = page.getByRole("group", { name: "Chief guest 1" });
  await guest.getByLabel("Person").selectOption({ label: SEED_PERSON.name });
  await submit(page, page.getByRole("button", { name: "Save changes" }));
  await expect.poll(() => store().meeting_guests.some((g) => g.person_id === "ad5eed00-0000-4000-8000-000000000040")).toBe(true);

  const digits = SEED_PERSON.phone.replace(/\D/g, "").slice(-10);
  const html100 = async () => (await (await page.request.get("/100")).text()).replace(/\s+/g, "");
  let html = await html100();
  expect(html).toContain(SEED_PERSON.name.replace(/\s+/g, ""));
  expect(html).not.toContain(digits);

  await page.goto("/admin/people");
  await page.getByRole("link", { name: SEED_PERSON.name }).click();
  await page.getByRole("checkbox", { name: "Show their phone number" }).check();
  await submit(page, page.getByRole("button", { name: "Save changes" }));
  await expect.poll(() => store().people.find((p) => p.full_name === SEED_PERSON.name)?.consent_phone).toBe(true);
  await expectNotice(page, "Saved");
  html = await html100();
  expect(html).toContain(digits);
});

test("A7 changing the contact phone changes the WhatsApp links on public pages", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/settings");
  await page.getByLabel("Contact phone").fill("+91 90000 00055");
  await submit(page, page.getByRole("button", { name: "Save settings" }));
  await expectNotice(page, "Saved");
  for (const path of ["/", "/contact", "/visit"]) {
    const html = await (await page.request.get(path)).text();
    expect(html, path).toContain("https://wa.me/919000000055");
    expect(html, path).not.toContain("https://wa.me/919159981834");
  }
  // a bad number is explained, not saved
  await page.getByLabel("Contact phone").fill("call me");
  await submit(page, page.getByRole("button", { name: "Save settings" }));
  await expect(page.getByRole("main").getByRole("alert").first()).toBeVisible();
  await expect(page.getByText("Enter a phone number with the country code")).toBeVisible();
});

test("A8 add an admin by email and remove one; the last admin cannot be removed", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/team");
  await expect(page.getByTestId("admin-row")).toHaveCount(1);
  // an invited login that never confirmed its email cannot be added
  await page.getByLabel("Their email").fill(FAKE_UNCONFIRMED.email);
  await submit(page, page.getByRole("button", { name: "Add as admin" }));
  await expect(page.getByText("That email has no confirmed account yet. Ask them to accept the invite first.").first()).toBeVisible();
  await expect(page.getByTestId("admin-row")).toHaveCount(1);

  await page.getByLabel("Their email").fill(FAKE_HELPER.email);
  await submit(page, page.getByRole("button", { name: "Add as admin" }));
  await expectNotice(page, "Added");
  await expect(page.getByTestId("admin-row")).toHaveCount(2);
  expect(store().admin_users.find((a) => a.user_id === FAKE_HELPER.id)?.added_by).toBe(FAKE_ADMIN.id);
  // emails, never user IDs, on the Team screen
  expect(await page.content()).not.toContain(FAKE_HELPER.id);

  const helperRow = page.getByTestId("admin-row").filter({ hasText: FAKE_HELPER.email });
  await helperRow.getByRole("button", { name: /^Remove/ }).click();
  await helperRow.getByRole("button", { name: "Yes, remove" }).click();
  await expectNotice(page, "Removed");
  await expect(page.getByTestId("admin-row")).toHaveCount(1);

  const me = page.getByTestId("admin-row").first();
  await me.getByRole("button", { name: /Remove myself/ }).click();
  await me.getByRole("button", { name: "Yes, remove" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("You cannot remove the last admin. Add another admin first.");
  await expect(page.getByTestId("admin-row")).toHaveCount(1);
});

test("A9 guests, RSVPs and messages show the right rows and the handled toggles persist", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/guests");
  const guests = page.getByTestId("guest-row");
  await expect(guests.first()).toContainText(SEED_GUESTS[1].name);
  await expect(guests.nth(1)).toContainText(SEED_GUESTS[0].name);
  await expect(guests.first().getByRole("link", { name: /^Call/ })).toHaveAttribute("href", "tel:+919000000012");
  await expect(guests.nth(1).getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/919000000011/);
  await guests.first().getByRole("button", { name: /Mark as followed up/ }).click();
  await expect(guests.first()).toContainText("Followed up");
  await page.reload();
  await expect(page.getByTestId("guest-row").first()).toContainText("Followed up");
  expect(store().guest_registrations.find((g) => g.full_name === SEED_GUESTS[1].name)?.handled).toBe(true);

  const groups = page.getByTestId("rsvp-group");
  await expect(groups.filter({ hasText: "Meeting #100" }).getByTestId("rsvp-total")).toHaveText("5");
  await expect(groups.filter({ hasText: "Meeting #105" }).getByTestId("rsvp-total")).toHaveText("2");

  await page.goto("/admin/messages");
  const msg = page.getByTestId("message-row").filter({ hasText: SEED_MESSAGE.name });
  await expect(msg).toContainText(SEED_MESSAGE.text);
  await expect(msg.getByRole("link", { name: `Email ${SEED_MESSAGE.email}` })).toHaveAttribute("href", new RegExp(`^mailto:${SEED_MESSAGE.email}`));
  await msg.getByRole("button", { name: /Mark as answered/ }).click();
  await expect(msg).toContainText("Answered");
  await page.reload();
  await expect(page.getByTestId("message-row").filter({ hasText: SEED_MESSAGE.name })).toContainText("Answered");
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true });

test("A10 add a meeting and publish it on a 375px phone with taps and typing only, in under 2 minutes", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const started = Date.now();
  let steps = 0;
  const step = async (fn: () => Promise<unknown>) => {
    steps += 1;
    await fn();
  };
  await page.goto("/admin");
  await step(() => page.getByLabel("Email").fill(FAKE_ADMIN.email));
  await step(() => page.getByLabel("Password").fill(FAKE_ADMIN.password));
  await waitForTurnstile(page);
  await step(() => page.getByRole("button", { name: "Sign in" }).tap());
  await step(() => page.getByRole("link", { name: "Add a meeting" }).first().tap());
  // number, start and end time are already filled in
  await step(() => page.getByLabel("Date").fill("2026-12-27"));
  await step(() => page.getByLabel(/^Theme/).fill("Test Theme Kindness"));
  await step(() => page.getByRole("button", { name: "Publish" }).tap());
  await expectNotice(page, "Saved and published");
  const seconds = (Date.now() - started) / 1000;
  test.info().annotations.push({ type: "steps", description: `${steps} steps in ${seconds.toFixed(1)}s` });
  console.log(`A10: ${steps} steps (taps and typing) in ${seconds.toFixed(1)} s`);
  expect(steps).toBeLessThanOrEqual(7);
  expect(seconds).toBeLessThan(120);
  const m = store().meetings.find((x) => x.theme === "Test Theme Kindness");
  expect(m?.status).toBe("published");
  expect(m?.starts_at).toBe("2026-12-27T10:30:00.000Z");
});
});
