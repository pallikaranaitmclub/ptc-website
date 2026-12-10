import { updateTag, revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import type { AdminContext } from "@/lib/admin/auth";
import { FakeAdminData } from "@/lib/admin/fake-data";
import { FAKE_ADMIN } from "@/lib/admin/fake-users";
import { FakeFormsBackend, FakeStore } from "@/lib/forms/backend/fake";

/**
 * W3 at unit level: each club save through the actions, on the fake store,
 * reaches the read door the public page uses, and refreshes that page's tag
 * and path. The browser tests (e2e/admin-club.spec.ts) do the same end to end.
 */

const ctx = vi.hoisted(() => ({ current: { state: "signed_out" } as AdminContext }));
vi.mock("@/lib/admin/auth", () => ({ getAdminContextForAction: async () => ctx.current }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import * as club from "./club";

const PERSON = "5eed0000-0000-4000-8000-000000000001";
const HIDDEN = "5eed0000-0000-4000-8000-000000000002";
const MEETING = "5eed0000-0000-4000-8000-000000000010";

function setup() {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }],
    people: [
      { id: PERSON, full_name: "Award Winner Test", bio: null, photo_path: null, phone: "+91 90000 00071", email: "winner.test@example.com", consent_profile: true, consent_photo: false, consent_phone: false, consent_email: true },
      { id: HIDDEN, full_name: "No Consent Test", bio: null, photo_path: null, phone: null, email: null, consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false },
    ],
    meetings: [
      { id: MEETING, number: 103, title: "Meeting #103", theme: null, starts_at: "2026-11-29T10:30:00.000Z", ends_at: "2026-11-29T12:30:00.000Z", status: "published", kind: "regular", venue_override: null, agenda: [] },
    ],
  });
  const data = new FakeAdminData(store, FAKE_ADMIN.id);
  ctx.current = { state: "admin", user: { id: FAKE_ADMIN.id, email: FAKE_ADMIN.email }, data };
  const doors = new FakeFormsBackend({ store, gateSecret: "x" });
  return { store, data, doors };
}

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const m = /^redirect:(.*)$/.exec((e as Error).message);
    if (m) return m[1];
    throw e;
  }
  return "no redirect";
}

beforeEach(() => {
  vi.mocked(updateTag).mockClear();
  vi.mocked(revalidatePath).mockClear();
});

describe("W3 saves reach the public read doors and refresh the right pages", () => {
  it("an award added on a meeting's screen takes the meeting's date, shows on the wall of fame and the recap, and goes back to the meeting", async () => {
    const { doors } = setup();
    const to = await redirectOf(
      club.saveAward(IDLE, form({ category: "meeting_award", title: "Best Speaker", person_id: PERSON, meeting_number: "103", awarded_on: "", published: "on", from: "meeting" })),
    );
    expect(to).toBe(`/admin/meetings/${MEETING}?award=saved#awards`);
    expect(await doors.publicAwards()).toEqual([
      expect.objectContaining({ full_name: "Award Winner Test", title: "Best Speaker", awarded_on: "2026-11-29", meeting_number: 103 }),
    ]);
    expect(updateTag).toHaveBeenCalledWith("content-awards");
    expect(revalidatePath).toHaveBeenCalledWith("/wall-of-fame");
    expect(revalidatePath).toHaveBeenCalledWith("/meetings/[number]", "page");
  });

  it("an award for an unknown meeting number is explained and not saved", async () => {
    const { doors } = setup();
    const result = await club.saveAward(IDLE, form({ category: "contest", title: "Winner", person_id: PERSON, meeting_number: "999", published: "on" }));
    expect(result.fieldErrors.meeting_number).toMatch(/No meeting has that number/);
    expect(await doors.publicAwards()).toEqual([]);
  });

  it("an award for a person without consent is saved but never shown", async () => {
    const { doors, store } = setup();
    await redirectOf(club.saveAward(IDLE, form({ category: "pathways", title: "Level 1", person_id: HIDDEN, awarded_on: "2026-11-30", published: "on" })));
    expect(store.state.awards).toHaveLength(1);
    expect(await doors.publicAwards()).toEqual([]);
  });

  it("a milestone shows on the journey, linked to its meeting", async () => {
    const { doors } = setup();
    const to = await redirectOf(
      club.saveMilestone(IDLE, form({ happened_on: "2026-11-29", title: "Test milestone", body: "It happened.", kind: "other", meeting_number: "103", published: "on" })),
    );
    expect(to).toMatch(/^\/admin\/journey\/[0-9a-f-]{36}\?saved=1$/);
    expect(await doors.publicMilestones()).toEqual([expect.objectContaining({ title: "Test milestone", meeting_number: 103, happened_on: "2026-11-29" })]);
    expect(updateTag).toHaveBeenCalledWith("content-milestones");
    expect(revalidatePath).toHaveBeenCalledWith("/journey");
  });

  it("a milestone story over 500 characters is refused", async () => {
    setup();
    const result = await club.saveMilestone(IDLE, form({ happened_on: "2026-11-29", title: "Long", body: "x".repeat(501), kind: "other" }));
    expect(result.fieldErrors.body).toMatch(/500/);
  });

  it("FAQs show in order, can be moved, and a draft stays hidden", async () => {
    const { doors, data } = setup();
    await redirectOf(club.saveFaq(IDLE, form({ question: "First?", answer: "One.", published: "on" })));
    await redirectOf(club.saveFaq(IDLE, form({ question: "Second?", answer: "Two.", published: "on" })));
    await redirectOf(club.saveFaq(IDLE, form({ question: "Draft?", answer: "Hidden." })));
    expect((await doors.publicFaqs()).map((f) => f.question)).toEqual(["First?", "Second?"]);
    const second = (await data.listFaqs())[1];
    expect(await club.moveFaq(IDLE, form({ id: second.id, direction: "up" }))).toMatchObject({ status: "ok" });
    expect((await doors.publicFaqs()).map((f) => f.question)).toEqual(["Second?", "First?"]);
    expect((await club.moveFaq(IDLE, form({ id: second.id, direction: "up" }))).status).toBe("error");
    expect(updateTag).toHaveBeenCalledWith("content-faqs");
    expect(revalidatePath).toHaveBeenCalledWith("/new-to-toastmasters");
  });

  it("a testimonial shows only with its own consent switch on", async () => {
    const { doors, data } = setup();
    await redirectOf(club.saveTestimonial(IDLE, form({ person_id: PERSON, quote: "Test words.", published: "on" })));
    expect(await doors.publicTestimonials()).toEqual([]);
    const [t] = await data.listTestimonials();
    await redirectOf(club.saveTestimonial(IDLE, form({ id: t.id, person_id: PERSON, quote: "Test words.", consent: "on", published: "on" })));
    expect((await doors.publicTestimonials()).map((r) => r.quote)).toEqual(["Test words."]);
    expect(revalidatePath).toHaveBeenCalledWith("/testimonials");
    expect(revalidatePath).toHaveBeenCalledWith("/");
    await redirectOf(club.saveTestimonial(IDLE, form({ id: t.id, person_id: PERSON, quote: "Test words.", byline: "  Founding member ", consent: "on", published: "on" })));
    expect((await doors.publicTestimonials()).map((r) => r.byline)).toEqual(["Founding member"]);
    expect((await data.getTestimonial(t.id))?.byline).toBe("Founding member");
    await redirectOf(club.saveTestimonial(IDLE, form({ id: t.id, person_id: PERSON, quote: "Test words.", byline: "   ", consent: "on", published: "on" })));
    expect((await data.getTestimonial(t.id))?.byline).toBeNull();
    const longLine = await club.saveTestimonial(IDLE, form({ person_id: PERSON, quote: "Q", byline: "b".repeat(81), consent: "on" }));
    expect(longLine.fieldErrors.byline).toBe("Keep the line to 80 characters or fewer.");
    const twoLines = await club.saveTestimonial(IDLE, form({ person_id: PERSON, quote: "Q", byline: "One\nTwo", consent: "on" }));
    expect(twoLines.fieldErrors.byline).toBe("Keep it to one line.");
    const long = await club.saveTestimonial(IDLE, form({ person_id: PERSON, quote: "x".repeat(401), consent: "on" }));
    expect(long.fieldErrors.quote).toMatch(/400/);
  });

  it("an officer shows on the ExCom page with the person's email only because that switch is on", async () => {
    const { doors } = setup();
    await redirectOf(club.saveOfficer(IDLE, form({ term_label: "2026-27", role: "Vice President Membership", person_id: PERSON, sort_order: "" })));
    expect(await doors.publicExcom()).toEqual([
      expect.objectContaining({ role: "Vice President Membership", full_name: "Award Winner Test", sort_order: 2, phone: null, email: "winner.test@example.com" }),
    ]);
    expect(updateTag).toHaveBeenCalledWith("content-excom");
    expect(revalidatePath).toHaveBeenCalledWith("/excom");
    const bad = await club.saveOfficer(IDLE, form({ term_label: "2026-28", role: "Chief", person_id: PERSON }));
    expect(bad.fieldErrors).toMatchObject({ term_label: expect.any(String), role: expect.any(String) });
  });

  it("deleting removes the row from the public door", async () => {
    const { doors, data } = setup();
    await redirectOf(club.saveFaq(IDLE, form({ question: "Gone?", answer: "Yes.", published: "on" })));
    const [faq] = await data.listFaqs();
    expect(await redirectOf(club.deleteFaq(IDLE, form({ id: faq.id })))).toBe("/admin/faqs?deleted=1");
    expect(await doors.publicFaqs()).toEqual([]);
  });
});
