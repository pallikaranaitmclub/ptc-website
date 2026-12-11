import { expect, test } from "@playwright/test";
import { FAKE_ADMIN } from "../src/lib/admin/fake-users";
import { T360_NAME_TAKEN } from "../src/lib/admin/messages";
import { ADMIN_URL, SEED_T360 } from "./admin-seed";
import { hasSidewaysScroll, seriousAxe, signIn, submit } from "./admin-helpers";
import { readStore } from "./forms-helpers";

/**
 * Role board on the admin screens (spec "PTC role board", AC8, AC9, AC11) on
 * the admin server (port 3104, fake store seeded by admin-seed.ts, clock fixed
 * at 11:00 AM India on Wednesday 2 Dec 2026). The T360 rows are seeded the way
 * the sync would leave them; the last successful sync was the evening before,
 * so the 8:00 AM run is more than an hour late.
 */
test.use({ baseURL: ADMIN_URL });
test.describe.configure({ mode: "serial" });

/** people.t360_name of a person in the admin server's store. */
const storedT360Name = (id: string) => (readStore(3104).people.find((p) => p.id === id) as { t360_name?: string | null } | undefined)?.t360_name;

test("AC8 meetings list: open roles per upcoming meeting, a T360 meeting with no site meeting, and the late sync warning (AC11)", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  // the dashboard flags the late sync
  await expect(page.getByTestId("t360-sync-late").getByRole("alert")).toContainText("The T360 update is late");

  await page.goto("/admin/meetings");
  const row104 = page.getByTestId("meeting-row").filter({ hasText: "Meeting #104" });
  await expect(row104.getByTestId("meeting-open-roles")).toHaveText("Open roles: 2 of 4");
  // the 100th Milestone Meeting (13 Dec) has no T360 meeting: no roles line
  await expect(page.getByTestId("meeting-row").filter({ hasText: "Meeting #100" }).getByTestId("meeting-open-roles")).toHaveCount(0);

  await expect(page.getByTestId("t360-orphans")).toContainText("T360 has a meeting on Sunday, 3 January 2027 with no site meeting.");

  const sync = page.getByTestId("t360-sync").getByRole("alert");
  await expect(sync).toContainText("The T360 update is late: the one due at 8:00 AM on Wednesday, 2 December 2026 has not worked.");
  await expect(sync).toContainText("Last T360 update: Tuesday, 1 December 2026, 8:01 PM (14 hours ago).");
  await expect(sync).toContainText("The last try was refused (bad_agenda_url).");
});

test("AC8 meeting screen: every role from T360 with the raw T360 name, not linked markers and the last update", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto(`/admin/meetings/${SEED_T360.siteMeetingId}`);
  const panel = page.locator("#t360-roles");
  await expect(panel.getByRole("heading", { level: 2, name: "Roles from T360" })).toBeVisible();
  const rows = panel.getByTestId("t360-role-row");
  await expect(rows).toHaveText([
    // Key roles, Speakers, TAG and support, then Other roles (the admin seed has no evaluator)
    `Toastmaster of the Day Booked: ${SEED_T360.linked.t360Name} (linked to ${SEED_T360.linked.name})`,
    "General Evaluator Open",
    `Prepared Speaker 1 Booked: ${SEED_T360.unlinkedT360Name} (not linked)`,
    "Timer Open",
    // an open extra: hidden on the public board, listed for admins
    "Table Topics Speaker 3 Open",
  ].map((t) => new RegExp(t.replace(/[()]/g, "\\$&").replace(/ /g, "\\s*"))));
  await expect(panel.getByRole("heading", { level: 3 })).toHaveText(["Key roles", "Speakers", "TAG and support", "Other roles"]);
  // opens in a new tab, and its name says so
  const t360Link = panel.getByRole("link", { name: /^Open this meeting in T360/ });
  await expect(t360Link).toHaveAttribute("href", SEED_T360.agendaUrl);
  await expect(t360Link).toHaveAccessibleName("Open this meeting in T360 (opens in a new tab)");
  await expect(panel.getByTestId("t360-sync")).toContainText("Last T360 update: Tuesday, 1 December 2026, 8:01 PM");

  // a meeting with no T360 meeting on its date says so
  await page.goto("/admin/meetings/00000000-0000-4000-8000-000000000100");
  await expect(page.locator("#t360-roles")).toContainText("T360 has no meeting on this date yet");
});

test("AC9 Name in T360 on a person: saved trimmed, and a name another person has is refused on the field", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.goto(`/admin/people/${SEED_T360.namePerson.id}`);
  const field = page.getByLabel(/^Name in T360/);
  await expect(page.getByText("The next T360 update links their role bookings to them")).toBeVisible();

  await field.fill("  Rb New T360 Name  ");
  await submit(page, page.getByRole("button", { name: "Save changes" }));
  await expect.poll(() => storedT360Name(SEED_T360.namePerson.id)).toBe("Rb New T360 Name");
  await expect(page.getByLabel(/^Name in T360/)).toHaveValue("Rb New T360 Name");

  // taken by the linked person, ignoring case and extra spaces
  await page.getByLabel(/^Name in T360/).fill(` ${SEED_T360.linked.t360Name.toLowerCase().replace(" ", "   ")} `);
  await submit(page, page.getByRole("button", { name: "Save changes" }));
  await expect(page.getByText(T360_NAME_TAKEN)).toBeVisible();
  await expect(page.getByLabel(/^Name in T360/)).toHaveAttribute("aria-invalid", "true");
  expect(storedT360Name(SEED_T360.namePerson.id)).toBe("Rb New T360 Name");
});

test("the role board screens have no serious accessibility problems and no sideways scroll at 375px", async ({ page }) => {
  await signIn(page, FAKE_ADMIN);
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of ["/admin", "/admin/meetings", `/admin/meetings/${SEED_T360.siteMeetingId}`, `/admin/people/${SEED_T360.namePerson.id}`]) {
    await page.goto(path);
    expect(await seriousAxe(page), path).toEqual([]);
    expect(await hasSidewaysScroll(page), path).toBe(false);
  }
});
