import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { FAKE_ADMIN, FAKE_HELPER, FAKE_UNCONFIRMED } from "../src/lib/admin/fake-users";
import { ADMIN_URL, SEED_GUESTS, SEED_MESSAGE, SEED_NOTE_OFFICER, SEED_PERSON, SEED_PHOTO_PERSON, SEED_SHOWN, SEED_WISHES } from "./admin-seed";
import { CONSENT_TEXT } from "../src/lib/admin/media-forms";
import { ONE_POSTER } from "../src/lib/admin/messages";
import { expectNotice, hasSidewaysScroll, seriousAxe, signIn, submit, tileCount } from "./admin-helpers";
import { makePng } from "./image-fixtures";
import { T_BEFORE } from "./celebration-seed";
import { pinBrowserClock, readStore, useUniqueIp, waitForTurnstile } from "./forms-helpers";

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
  // The browser keeps the admin server's clock (T_BEFORE, Wednesday 2 Dec), so the
  // meeting on 3 Dec is always still ahead, whatever the real date is.
  await pinBrowserClock(visitor, T_BEFORE);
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
  await page.getByRole("link", { name: /^Meeting #105/ }).click();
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

/** Watches layout shifts from the first paint (CLS); read them with layoutShifts(page). */
async function watchLayoutShifts(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as { __shifts: unknown[] }).__shifts = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
        if (!e.hadRecentInput) (window as unknown as { __shifts: unknown[] }).__shifts.push({ value: e.value, at: Math.round(e.startTime) });
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
}
const layoutShifts = (page: Page) => page.evaluate(() => (window as unknown as { __shifts: { value: number }[] }).__shifts);

/** L5: one H1, axe clean and no sideways scroll at 375px. */
async function checkPhonePage(page: Page, path: string): Promise<void> {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 }), path).toHaveCount(1);
  expect(await hasSidewaysScroll(page), path).toBe(false);
  expect(await seriousAxe(page), path).toEqual([]);
}

const LEADER_MESSAGE = "Congratulations on 100 meetings!\nKeep learning, keep leading.\n<b>Not bold</b> <script>alert(1)</script>";
const leaders = (page: Page) => page.getByRole("region", { name: "Messages from our leaders" });

test("L3 a leader's message on the milestone meeting shows on /100 (before and in the recap) and the meeting's page; switching the person off removes it", async ({ page, browser }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/meetings");
  await page.getByRole("link", { name: /^Meeting #105/ }).click();
  await expect(page.getByTestId("guests-consent-note")).toContainText('"Show this person on the website" is on for them in People');
  // A6 made the seeded person (switched on) a chief guest of Meeting #105, now the milestone meeting
  const guest = page.getByRole("group", { name: "Chief guest 1" });
  await guest.getByLabel("Role", { exact: true }).fill("District Director");
  const box = guest.getByRole("textbox", { name: /^Their message/ });
  await expect(guest.getByText("0 of 1000 characters")).toBeVisible();
  await box.fill(LEADER_MESSAGE);
  await expect(guest.getByText(`${[...LEADER_MESSAGE].length} of 1000 characters`)).toBeVisible();
  await submit(page, page.getByRole("button", { name: "Save changes" }));
  await expectNotice(page, "Saved and published");
  await expect.poll(() => store().meeting_guests.find((g) => g.person_id === "ad5eed00-0000-4000-8000-000000000040")?.message).toBe(LEADER_MESSAGE);

  // before the meeting, on /100 and on the meeting's page: name, role, the message as plain text with its line breaks
  const visitor = await browser.newPage({ baseURL: ADMIN_URL });
  await pinBrowserClock(visitor, T_BEFORE);
  for (const path of ["/100", "/meetings/105"]) {
    await visitor.goto(path);
    await expect(leaders(visitor), path).toBeVisible();
    await expect(leaders(visitor)).toContainText(SEED_PERSON.name);
    await expect(leaders(visitor)).toContainText("District Director");
    expect(await leaders(visitor).locator("blockquote p").innerText()).toBe(LEADER_MESSAGE);
    await expect(leaders(visitor).locator("b, script")).toHaveCount(0);
    // no photo: this person has not agreed to one
    await expect(leaders(visitor).getByRole("img")).toHaveCount(0);
  }
  // the chief guests list keeps working
  await visitor.goto("/100");
  await expect(visitor.getByRole("main")).toContainText(SEED_PERSON.name);
  await visitor.close();

  // after the meeting: in the recap of /100
  const later = await browser.newPage({ baseURL: ADMIN_URL });
  await pinBrowserClock(later, "2026-12-03T13:00:00.000Z");
  await later.goto("/100");
  await expect(later.getByRole("heading", { name: "Thank you for celebrating our 100th Milestone Meeting with us" })).toBeVisible();
  await expect(leaders(later)).toBeVisible();
  expect(await leaders(later).locator("blockquote p").innerText()).toBe(LEADER_MESSAGE);
  await later.close();

  // L5 at 375px with the messages: one H1, axe clean, no sideways scroll, and nothing shifts while /100 loads
  const phoneContext = await browser.newContext({ baseURL: ADMIN_URL, viewport: { width: 375, height: 812 } });
  const phone = await phoneContext.newPage();
  await pinBrowserClock(phone, T_BEFORE);
  await watchLayoutShifts(phone);
  await checkPhonePage(phone, "/100");
  await expect(leaders(phone)).toBeVisible();
  await phone.waitForLoadState("load");
  await phone.evaluate(() => document.fonts.ready);
  expect(await layoutShifts(phone)).toEqual([]);
  await checkPhonePage(phone, "/meetings/105");
  await phoneContext.close();

  // A new leader added on the meeting screen without leaving it: a private guest of honour, listed as chief guest 2
  const add = page.getByRole("form", { name: "Add a new leader" });
  await add.getByLabel("Leader's full name").fill("Quick Leader Test");
  await add.getByLabel(/^Their role at this meeting/).fill("Club Mentor");
  await submit(page, add.getByRole("button", { name: "Add this leader" }));
  await expect(page).toHaveURL(/\/admin\/meetings\/[0-9a-f-]{36}\?leader=[0-9a-f-]{36}#guests$/);
  await expectNotice(page, "Quick Leader Test is added as a chief guest");
  const quick = store().people.find((p) => p.full_name === "Quick Leader Test")!;
  expect(quick).toMatchObject({ kind: "guest_of_honour", consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false });
  const second = page.getByRole("group", { name: "Chief guest 2" });
  await expect(second.getByLabel("Person")).toHaveValue(quick.id);
  await expect(second.getByLabel("Role", { exact: true })).toHaveValue("Club Mentor");
  // the first guest's message is kept
  await expect(page.getByRole("group", { name: "Chief guest 1" }).getByRole("textbox", { name: /^Their message/ })).toHaveValue(LEADER_MESSAGE);
  const html100 = async () => (await page.request.get("/100")).text();
  expect(await html100()).not.toContain("Quick Leader Test");

  // "Show this person on the website" off: the message, name and photo are gone from /100 and the meeting's page
  await page.goto("/admin/people");
  await page.getByRole("link", { name: SEED_PERSON.name }).click();
  await page.getByRole("checkbox", { name: "Show this person on the website" }).uncheck();
  await submit(page, page.getByRole("button", { name: "Save changes" }));
  await expectNotice(page, "Saved");
  for (const path of ["/100", "/meetings/105"]) {
    const html = await (await page.request.get(path)).text();
    expect(html, path).not.toContain("Keep learning, keep leading.");
    expect(html, path).not.toContain("Messages from our leaders");
    expect(html, path).not.toContain(SEED_PERSON.name);
  }
});

test("L3 an officer's note shows on Our ExCom under the name and role, line breaks kept; switching the person off removes it", async ({ page }) => {
  const NOTE = "Being Secretary taught me to listen.\nAnd to write things down.";
  await signIn(page, FAKE_ADMIN);
  await page.goto(`/admin/excom/${SEED_NOTE_OFFICER.officerId}`);
  await expect(page.getByText("3 or 4 lines on what this role taught you")).toBeVisible();
  await page.getByRole("textbox", { name: /^Note from this officer \(optional\)/ }).fill(NOTE);
  await expect(page.getByText(`${[...NOTE].length} of 400 characters`)).toBeVisible();
  await submit(page, page.getByRole("button", { name: "Save changes" }));
  await expectNotice(page, "Saved");
  expect(store().officer_terms.find((o) => o.id === SEED_NOTE_OFFICER.officerId)?.note).toBe(NOTE);

  await page.goto("/excom");
  const card = page.getByRole("listitem").filter({ hasText: SEED_NOTE_OFFICER.name });
  await expect(card).toContainText("Secretary");
  expect(await card.getByTestId("officer-note").innerText()).toBe(NOTE);
  await checkPhonePage(page, "/excom");

  // a note over 400 characters is explained, not saved
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/admin/excom/${SEED_NOTE_OFFICER.officerId}`);
  await page.getByRole("textbox", { name: /^Note from this officer/ }).fill("n".repeat(401));
  await expect(page.getByText("401 of 400 characters: 1 too many")).toBeVisible();
  await submit(page, page.getByRole("button", { name: "Save changes" }));
  await expect(page.getByText("Keep the note to 400 characters or fewer.")).toBeVisible();
  expect(store().officer_terms.find((o) => o.id === SEED_NOTE_OFFICER.officerId)?.note).toBe(NOTE);

  await page.goto("/admin/people");
  await page.getByRole("link", { name: SEED_NOTE_OFFICER.name }).click();
  await page.getByRole("checkbox", { name: "Show this person on the website" }).uncheck();
  await submit(page, page.getByRole("button", { name: "Save changes" }));
  await expectNotice(page, "Saved");
  const html = await (await page.request.get("/excom")).text();
  expect(html).not.toContain("Being Secretary taught me to listen.");
  expect(html).not.toContain(SEED_NOTE_OFFICER.name);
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

test("A7b the President's message shows on the home page and /excom only with a message, a name and consent; it can be cleared", async ({ page }) => {
  const region = () => page.getByRole("region", { name: "A message from our President" });
  const CONSENT = "The President agreed to this message, name and photo being on the website";
  const MESSAGE = "Welcome to our club.\nCome as our guest this Sunday.\n<b>Not bold</b> <script>alert(1)</script>";
  const NAME = "Test President Name";
  const setting = (key: string) => store().site_settings.find((r) => r.key === key);
  const publicHtml = async (path: string) => (await page.request.get(path)).text();

  await signIn(page, FAKE_ADMIN);
  for (const path of ["/", "/excom"]) {
    await page.goto(path);
    await expect(region()).toHaveCount(0);
  }

  // A message and a name without consent: saved, but private and not shown.
  await page.goto("/admin/settings");
  await page.getByRole("textbox", { name: /^President's message/ }).fill(MESSAGE);
  await page.getByRole("textbox", { name: /^President's name/ }).fill(NAME);
  await expect(page.getByRole("checkbox", { name: CONSENT })).not.toBeChecked();
  await submit(page, page.getByRole("button", { name: "Save settings" }));
  await expectNotice(page, "Saved");
  expect(setting("president.message")).toMatchObject({ value: MESSAGE, is_public: false });
  expect(setting("president.name")).toMatchObject({ value: NAME, is_public: false });
  expect(setting("president.consent")).toMatchObject({ value: false });
  for (const path of ["/", "/excom"]) expect(await publicHtml(path), path).not.toContain(NAME);

  // With consent: shown on both pages as plain text, line breaks kept, at the top of /excom.
  await page.getByRole("checkbox", { name: CONSENT }).check();
  await submit(page, page.getByRole("button", { name: "Save settings" }));
  await expectNotice(page, "Saved");
  expect(setting("president.message")).toMatchObject({ is_public: true });
  for (const path of ["/", "/excom"]) {
    await page.goto(path);
    await expect(region()).toBeVisible();
    await expect(region()).toContainText(NAME);
    await expect(region()).toContainText("President, Pallikaranai Toastmasters Club");
    const shown = await region().getByTestId("president-message").innerText();
    expect(shown).toBe(MESSAGE);
    await expect(region().locator("b, script")).toHaveCount(0);
  }
  const top = await page.evaluate(() => {
    const president = document.getElementById("president-title");
    const firstTerm = document.querySelector("main h2:not(#president-title)");
    return president && firstTerm ? president.compareDocumentPosition(firstTerm) & Node.DOCUMENT_POSITION_FOLLOWING : 0;
  });
  expect(top).toBeTruthy();

  // Cleared: nothing at all, even with consent still on.
  await page.goto("/admin/settings");
  await expect(page.getByRole("textbox", { name: /^President's message/ })).toHaveValue(MESSAGE);
  await page.getByRole("textbox", { name: /^President's message/ }).fill("");
  await submit(page, page.getByRole("button", { name: "Save settings" }));
  await expectNotice(page, "Saved");
  expect(setting("president.message")).toMatchObject({ value: "" });
  for (const path of ["/", "/excom"]) {
    await page.goto(path);
    await expect(region()).toHaveCount(0);
  }

  // Consent off again, so later tests see the site without the message.
  await page.goto("/admin/settings");
  await page.getByRole("textbox", { name: /^President's name/ }).fill("");
  await page.getByRole("checkbox", { name: CONSENT }).uncheck();
  await submit(page, page.getByRole("button", { name: "Save settings" }));
  await expectNotice(page, "Saved");
});

test("L4 the President's photo shows with the President's message only when the President's person agreed to be shown and to their photo", async ({ page }) => {
  const region = () => page.getByRole("region", { name: "A message from our President" });
  const CONSENT = "The President agreed to this message, name and photo being on the website";
  const ALT = `${SEED_PHOTO_PERSON.name}, President of Pallikaranai Toastmasters Club`;
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/settings");
  await page.getByRole("textbox", { name: /^President's message/ }).fill("Welcome to our club.\nCome as our guest.");
  await page.getByRole("textbox", { name: /^President's name/ }).fill(SEED_PHOTO_PERSON.name);
  await page.getByRole("checkbox", { name: CONSENT }).check();
  await submit(page, page.getByRole("button", { name: "Save settings" }));
  await expectNotice(page, "Saved");

  // no President in the newest term yet: the message shows without a photo.
  // Seen once in three runs: /excom one save behind on the first visit (a rebuild of it was running
  // when the settings were saved), so each page gets a few short reloads before it must be right.
  const visit = (path: string, ready: () => Locator) =>
    expect(async () => {
      await page.goto(path);
      await expect(ready()).toBeVisible({ timeout: 1000 });
    }, path).toPass({ timeout: 10_000 });
  for (const path of ["/", "/excom"]) {
    await visit(path, region);
    await expect(region().getByTestId("president-message")).toBeVisible();
    await expect(region().getByRole("img")).toHaveCount(0);
  }

  // the person with both switches on becomes President of 2026-27: their photo shows, with alt text
  await page.goto("/admin/excom/new");
  await page.getByLabel("Term", { exact: true }).fill("2026-27");
  await page.getByLabel("Role", { exact: true }).selectOption("President");
  await page.getByLabel("Who", { exact: true }).selectOption({ label: SEED_PHOTO_PERSON.name });
  await submit(page, page.getByRole("button", { name: "Add this officer" }));
  await expectNotice(page, "Saved");
  await expect(page).toHaveURL(/\/admin\/excom\/[0-9a-f-]{36}\?saved=1$/);
  const officerPage = new URL(page.url()).pathname;
  for (const path of ["/", "/excom"]) {
    const photo = region().getByRole("img", { name: ALT });
    await visit(path, () => photo);
    await expect.poll(() => photo.evaluate((img) => (img as HTMLImageElement).naturalWidth), { message: path }).toBeGreaterThan(0);
    await expect(region().getByTestId("president-message")).toBeVisible();
  }
  await checkPhonePage(page, "/excom");
  await checkPhonePage(page, "/");
  await page.setViewportSize({ width: 1280, height: 800 });

  // the President is someone without photo consent: the message stays, the photo goes
  await page.goto(officerPage);
  await page.getByLabel("Who", { exact: true }).selectOption({ label: SEED_SHOWN.name });
  await submit(page, page.getByRole("button", { name: "Save changes" }));
  await expectNotice(page, "Saved");
  for (const path of ["/", "/excom"]) {
    await expect(async () => {
      await page.goto(path);
      await expect(region().getByTestId("president-message")).toBeVisible({ timeout: 1000 });
      await expect(region().getByRole("img")).toHaveCount(0, { timeout: 1000 });
    }, path).toPass({ timeout: 10_000 });
  }

  // Clean up so later tests see the site as before: remove that officer, clear the message and consent.
  await page.goto(officerPage);
  await page.getByText("Delete this officer", { exact: true }).click();
  await submit(page, page.getByRole("button", { name: "Yes, delete this officer" }));
  await page.goto("/admin/settings");
  await page.getByRole("textbox", { name: /^President's message/ }).fill("");
  await page.getByRole("textbox", { name: /^President's name/ }).fill("");
  await page.getByRole("checkbox", { name: CONSENT }).uncheck();
  await submit(page, page.getByRole("button", { name: "Save settings" }));
  await expectNotice(page, "Saved");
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

test("the top loading bar shows while a slow admin page opens", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/admin");
  await page.route(/[?&]_rsc=/, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  const bar = page.getByRole("progressbar", { name: "Loading the page" });
  await page.getByRole("navigation").getByRole("link", { name: "Messages" }).first().click();
  await expect(bar).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/messages$/);
  await expect(bar).toHaveCount(0);
  await page.unroute(/[?&]_rsc=/);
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

test("A9b a guest registration can be deleted with a second, clear tap", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto("/admin/guests");
  const rows = page.getByTestId("guest-row");
  await expect(rows).toHaveCount(SEED_GUESTS.length);
  const row = rows.filter({ hasText: SEED_GUESTS[0].name });
  await row.locator("summary", { hasText: "Delete this registration" }).click();
  await row.getByRole("button", { name: "Yes, delete this registration" }).click();
  await expect(page.getByTestId("guest-row")).toHaveCount(SEED_GUESTS.length - 1);
  await expect(page.getByTestId("guest-row").filter({ hasText: SEED_GUESTS[0].name })).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("guest-row")).toHaveCount(SEED_GUESTS.length - 1);
  expect(store().guest_registrations.some((g) => g.full_name === SEED_GUESTS[0].name)).toBe(false);
});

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

/** Sum of layout-shift entries from page load until now (0 means nothing moved). */
async function layoutShift(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let total = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) total += e.value;
        }).observe({ type: "layout-shift", buffered: true });
        setTimeout(() => resolve(total), 500);
      }),
  );
}

const pageText = async (page: Page, path: string) => (await (await page.request.get(path)).text()).replace(/\s+/g, " ");

test("K3 + K5 meeting photos by kind: poster, group photo and winner photo from the meeting screen, shown in the right places; unticking consent takes the poster off", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, FAKE_ADMIN);
  // the meeting on the home page's next meeting card (deterministic here: this file runs in order)
  const visitorContext = await browser.newContext({ baseURL: ADMIN_URL, viewport: { width: 375, height: 812 } });
  const visitor = await visitorContext.newPage();
  await pinBrowserClock(visitor, T_BEFORE);
  await visitor.goto("/");
  const label = await visitor.locator("#next-meeting-title + p").innerText();
  const number = Number(/#(\d+)/.exec(label)?.[1]);
  await expect(visitor.getByTestId("next-meeting-poster")).toHaveCount(0);
  const meeting = store().meetings.find((m) => m.number === number)!;
  expect(meeting.status).toBe("published");

  await page.goto(`/admin/meetings/${meeting.id}#photos`);
  const section = page.locator("#photos");
  await expect(section.getByRole("heading", { level: 2, name: "Photos" })).toBeVisible();
  await expect(section).toContainText("A meeting shows one poster.");
  const upload = async (kind: string, name: string, width: number, height: number) => {
    const cards = section.getByTestId(`admin-photo-group-${kind}`).getByTestId("photo-card");
    const before = await cards.count();
    await section.getByTestId(`photo-input-${kind}`).setInputFiles({ name, mimeType: "image/png", buffer: makePng(width, height, [[0, 65, 101], [242, 223, 116], [119, 36, 50]]) });
    await expect(cards).toHaveCount(before + 1, { timeout: 20_000 });
    await expect(section.getByRole("status").filter({ hasText: "1 photo added" })).toBeVisible();
  };
  const publishCard = async (kind: string, alt: string, caption?: string, index = 0) => {
    const card = section.getByTestId(`admin-photo-group-${kind}`).getByTestId("photo-card").nth(index);
    await card.getByLabel("Describe the photo").fill(alt);
    if (caption) await card.getByLabel(/^Caption/).fill(caption);
    await card.getByRole("checkbox", { name: CONSENT_TEXT }).check();
    await card.getByRole("checkbox", { name: "Publish" }).check();
    await submit(page, card.getByRole("button", { name: "Save photo" }));
  };
  await upload("poster", "poster.png", 900, 1125);
  await upload("group", "group.png", 1500, 1000);
  await upload("winner", "winner.png", 900, 1125);
  await expect(section.getByRole("heading", { level: 3, name: "Poster (1)" })).toBeVisible();
  await expect(section.getByRole("heading", { level: 3, name: "Group photos (1)" })).toBeVisible();
  await expect(section.getByRole("heading", { level: 3, name: "Winners (1)" })).toBeVisible();
  const posterAlt = `Test poster for Meeting #${number}`;
  await publishCard("poster", posterAlt);
  await expect(section.getByTestId("admin-photo-group-poster").getByTestId("photo-status")).toHaveText("On the website");
  await publishCard("group", "Test group photo of everyone");
  await publishCard("winner", "Test winner holding a ribbon", "Best Speaker: Test Winner Name");
  await expect(section.getByTestId("photo-status")).toHaveText(["On the website", "On the website", "On the website"]);
  const files = store().storage_objects.filter((o) => o.name.startsWith(`photos/${number}/`));
  expect(files.map((f) => f.bucket_id)).toEqual(["public-media", "public-media", "public-media"]);
  expect(store().photos.filter((p) => p.meeting_id === meeting.id).map((p) => p.kind).sort()).toEqual(["group", "poster", "winner"]);

  // one poster per meeting: a second one stays private, and the screen says why
  await upload("poster", "poster-2.png", 900, 1125);
  await publishCard("poster", "A second test poster", undefined, 1);
  await expect(section.getByText(ONE_POSTER)).toBeVisible();
  await expect(section.getByTestId("admin-photo-group-poster").getByTestId("photo-status").nth(1)).toHaveText("Private: only admins can see it");

  // the recap page: poster near the top, the group photo leads the recap, the winner in the Winners strip
  await expect.poll(() => pageText(page, `/meetings/${number}`)).toContain(posterAlt);
  await visitor.goto(`/meetings/${number}`);
  await expect(visitor.locator("h1")).toHaveCount(1);
  await expect(visitor.getByTestId("meeting-poster").locator("img")).toHaveAttribute("alt", posterAlt);
  await expect(visitor.getByTestId("recap-group-photos").locator("img")).toHaveAttribute("alt", "Test group photo of everyone");
  const winners = visitor.getByTestId("recap-winners");
  await expect(winners.locator("img")).toHaveAttribute("alt", "Test winner holding a ribbon");
  await expect(winners).toContainText("Best Speaker: Test Winner Name");
  await expect(visitor.getByRole("heading", { level: 3, name: "Winners" })).toBeVisible();
  await expect(visitor.getByRole("link", { name: "See all 3 photos" })).toHaveAttribute("href", `/gallery/${number}`);
  expect(await visitor.content()).not.toContain("A second test poster");
  // K5 on the recap with poster and photos: axe clean at 375px, no sideways scroll, nothing moves while images load
  expect(await seriousAxe(visitor)).toEqual([]);
  expect(await hasSidewaysScroll(visitor)).toBe(false);
  await visitor.mouse.wheel(0, 4000);
  await visitor.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>("main img")].every((i) => i.complete && i.naturalWidth > 0));
  await visitor.mouse.wheel(0, -4000);
  expect(await layoutShift(visitor)).toBe(0);

  // the album, grouped by kind; a recap photo opens in its viewer
  await visitor.goto(`/gallery/${number}`);
  await expect(visitor.locator("h1")).toHaveCount(1);
  await expect(visitor.getByRole("heading", { level: 3 })).toHaveText(["Poster", "Group photos", "Winners"]);
  await expect(visitor.getByTestId("album-group-winner")).toContainText("Best Speaker: Test Winner Name");
  expect(await seriousAxe(visitor)).toEqual([]);
  expect(await hasSidewaysScroll(visitor)).toBe(false);
  await visitor.goto(`/gallery/${number}#photo-3`);
  await expect(visitor.locator("#photo-3 img")).toHaveAttribute("alt", "Test winner holding a ribbon");
  await visitor.keyboard.press("Escape");
  await expect(visitor.locator("#photo-3")).toBeHidden();

  // the poster thumbnail on the home next meeting card and the /meetings upcoming card
  await visitor.goto("/");
  await expect(visitor.getByTestId("next-meeting-poster").locator("img")).toHaveAttribute("alt", posterAlt);
  expect(await layoutShift(visitor)).toBe(0);
  expect(await seriousAxe(visitor)).toEqual([]);
  expect(await hasSidewaysScroll(visitor)).toBe(false);
  await visitor.goto("/meetings");
  const upcoming = visitor.getByRole("list", { name: "Upcoming meetings" }).getByRole("listitem").filter({ hasText: `Meeting #${number}` });
  await expect(upcoming.getByTestId("upcoming-poster").locator("img")).toHaveAttribute("alt", posterAlt);
  expect(await seriousAxe(visitor)).toEqual([]);
  expect(await hasSidewaysScroll(visitor)).toBe(false);

  // the gallery screen shows the same groups and has a kind selector for uploads
  await page.goto(`/admin/gallery?meeting=${meeting.id}`);
  await expect(page.getByTestId("upload-kind").locator("option")).toHaveText(["Poster", "Group photo", "Winner photo", "Moment"]);
  await expect(page.getByRole("heading", { level: 3, name: "Poster (2)" })).toBeVisible();

  const shots = process.env.PTC_SHOTS_DIR;
  if (shots) {
    const shooterContext = await browser.newContext({ baseURL: ADMIN_URL, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    await shooterContext.addCookies(await page.context().cookies());
    const shooter = await shooterContext.newPage();
    await pinBrowserClock(shooter, T_BEFORE);
    await shooter.goto(`/admin/meetings/${meeting.id}`);
    await shooter.locator("#photos").screenshot({ path: join(shots, "kinds-admin-photos.png") });
    await shooter.goto(`/meetings/${number}`);
    await shooter.mouse.wheel(0, 4000);
    await shooter.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>("main img")].every((i) => i.complete && i.naturalWidth > 0));
    await shooter.mouse.wheel(0, -4000);
    await shooter.screenshot({ path: join(shots, "kinds-recap.png"), fullPage: true });
    await shooter.goto("/");
    await shooter.getByTestId("next-meeting-poster").scrollIntoViewIfNeeded();
    await shooter.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>("[data-testid=next-meeting-poster] img")].every((i) => i.complete && i.naturalWidth > 0));
    await shooter.locator("#next-meeting-title").locator("xpath=ancestor::section[1]").screenshot({ path: join(shots, "kinds-home-card.png") });
    await shooterContext.close();
  }

  // unticking consent takes the poster off everywhere, and its file goes back to private-media
  const posterCard = section.getByTestId("admin-photo-group-poster").getByTestId("photo-card").first();
  await page.goto(`/admin/meetings/${meeting.id}#photos`);
  await posterCard.getByRole("checkbox", { name: CONSENT_TEXT }).uncheck();
  await submit(page, posterCard.getByRole("button", { name: "Save photo" }));
  await expect(section.getByTestId("admin-photo-group-poster").getByTestId("photo-status").first()).toHaveText("Private: only admins can see it");
  const posterRow = store().photos.find((p) => p.alt_text === posterAlt)!;
  expect(posterRow).toMatchObject({ consent_confirmed: false, published: false });
  expect(posterRow.storage_path.startsWith("private-media/")).toBe(true);
  const posterFile = posterRow.storage_path.slice("private-media/".length);
  expect(store().storage_objects.find((o) => o.name === posterFile)?.bucket_id).toBe("private-media");
  expect((await page.request.get(`/fake-media/public/public-media/${posterFile}`)).status()).toBe(404);
  await expect.poll(() => pageText(page, `/meetings/${number}`)).not.toContain(posterAlt);
  expect(await pageText(page, `/gallery/${number}`)).not.toContain(posterAlt);
  await expect.poll(() => pageText(page, "/")).not.toContain(posterAlt);
  expect(await pageText(page, "/meetings")).not.toContain(posterAlt);
  await visitorContext.close();
});
