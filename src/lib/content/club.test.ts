import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFormsBackend, FakeStore, type FakeState } from "@/lib/forms/backend/fake";
import type { PublicReader } from "@/lib/forms/reader";
import type { Meeting, Milestone, Officer, OfficerTerm } from "./types";
import { meetingBadge } from "./club";

/**
 * Wave 2 content: the pure helpers behind /meetings, /journey, /wall-of-fame
 * and /excom, and (W2) the getters read through the fake doors, which mirror
 * the SQL consent masking (contract.test.ts checks the fake against the SQL).
 */

const reader = vi.hoisted(() => ({ current: null as PublicReader | null }));
vi.mock("@/lib/forms/reader", () => ({ publicReader: () => reader.current }));

import {
  excomTerms,
  getAwards,
  getExcom,
  getFaqs,
  getMeetingDetail,
  getMilestones,
  journeyEntries,
  meetingsPage,
  neighbours,
  parseAwardType,
  parsePage,
  presidentPortrait,
  roleRank,
  testimonialLine,
  testimonialRoles,
} from "./club";
import { getHomeTestimonials } from "./index";
import { isTermLabel, termName } from "./officer-terms";

const id = (n: number) => `ab000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sunday = (weeksAgo: number) => new Date(Date.UTC(2026, 10, 29, 10, 30) - weeksAgo * 7 * 86_400_000).toISOString();
const meeting = (number: number, startsAt: string): Meeting => ({
  number,
  startsAt,
  endsAt: new Date(Date.parse(startsAt) + 2 * 3_600_000).toISOString(),
  theme: null,
});
const NOW = new Date("2026-12-02T05:30:00.000Z");

describe("parsePage", () => {
  it("reads ?page=, and anything odd is page 1", () => {
    expect(parsePage("3")).toBe(3);
    expect(parsePage(["2", "5"])).toBe(2);
    for (const v of [undefined, "", "0", "-1", "abc", "1.5", "99999"]) expect(parsePage(v)).toBe(1);
  });
});

describe("meetingsPage (P1, W4)", () => {
  const past = Array.from({ length: 45 }, (_, i) => meeting(60 + i, sunday(44 - i)));
  const upcoming = [meeting(106, "2026-12-20T10:30:00.000Z"), meeting(105, "2026-12-06T10:30:00.000Z")];
  const list = [...upcoming, ...past];

  it("lists upcoming meetings soonest first, a meeting in progress included", () => {
    const inProgress = meeting(107, "2026-12-02T05:00:00.000Z");
    expect(meetingsPage([...list, inProgress], NOW, 1).upcoming.map((m) => m.number)).toEqual([107, 105, 106]);
  });

  it("pages past meetings 20 at a time, newest first", () => {
    const p1 = meetingsPage(list, NOW, 1);
    expect(p1.past).toHaveLength(20);
    expect(p1.past[0].number).toBe(104);
    expect(p1.pageCount).toBe(3);
    expect(p1.pastTotal).toBe(45);
    const p3 = meetingsPage(list, NOW, 3);
    expect(p3.past.map((m) => m.number)).toEqual([64, 63, 62, 61, 60]);
    expect(meetingsPage(list, NOW, 4).past).toEqual([]);
  });

  it("has one page and no past meetings when nothing has happened yet", () => {
    expect(meetingsPage(upcoming, NOW, 1)).toMatchObject({ past: [], pageCount: 1, pastTotal: 0 });
  });

  it("finds the meetings before and after one", () => {
    const n = neighbours(list, 104);
    expect(n.previous?.number).toBe(103);
    expect(n.next?.number).toBe(105);
    expect(neighbours(list, 60).previous).toBeNull();
    expect(neighbours(list, 999)).toEqual({ previous: null, next: null });
  });
});

describe("journeyEntries (P3, W5)", () => {
  const list: Milestone[] = [
    { id: "b", date: "2026-12-13", title: "100th Milestone Meeting", body: null, kind: "milestone", meetingNumber: 100 },
    { id: "a", date: "2024-10-01", title: "Club chartered", body: null, kind: "charter", meetingNumber: null },
    { id: "c", date: "2026-02-22", title: "Contest", body: null, kind: "contest", meetingNumber: 67 },
    { id: "d", date: "2026-08-30", title: "Other contest", body: null, kind: "contest", meetingNumber: 92 },
  ];

  it("puts the oldest first and links the 100th Milestone Meeting to /100", () => {
    const entries = journeyEntries(list, [92], 100);
    expect(entries.map((e) => e.id)).toEqual(["a", "c", "d", "b"]);
    expect(entries[3]).toMatchObject({ href: "/100" });
  });

  it("links a meeting only when its recap page exists", () => {
    const entries = journeyEntries(list, [92], 100);
    expect(entries[1].href).toBeNull();
    expect(entries[2].href).toBe("/meetings/92");
    expect(entries[0].href).toBeNull();
  });

  it("the seed starts with the charter on 1 Oct 2024 and has the 100th Milestone Meeting on 13 Dec 2026", async () => {
    reader.current = null;
    const seed = journeyEntries(await getMilestones(), [], 100);
    expect(seed[0]).toMatchObject({ date: "2024-10-01", title: "Club chartered" });
    expect(seed.at(-1)).toMatchObject({ date: "2026-12-13", href: "/100" });
  });

  it("R1 the seed states only approved facts: #67 is the club contests, #92 has no confirmed date", async () => {
    reader.current = null;
    const seed = journeyEntries(await getMilestones(), [], 100);
    expect(seed.map((m) => [m.meetingNumber, m.title, m.date, m.isPlaceholder ?? false])).toEqual([
      [null, "Club chartered", "2024-10-01", false],
      [67, "Club contests", "2026-02-22", false],
      [92, "Club Evaluation contest", null, true],
      [100, "100th Milestone Meeting", "2026-12-13", false],
    ]);
  });
});

describe("R5 only the celebration's meeting is the 100th Milestone Meeting", () => {
  const m = (number: number, kind: Meeting["kind"]): Meeting => ({ number, kind, startsAt: "2026-12-13T10:30:00Z", endsAt: "2026-12-13T12:30:00Z", theme: null });
  it("labels and links the celebration meeting to /100", () => {
    expect(meetingBadge(m(100, "milestone"), 100)).toEqual({ label: "100th Milestone Meeting", href: "/100", isCelebration: true });
  });
  it("another milestone meeting is a plain milestone meeting with its own page", () => {
    expect(meetingBadge(m(150, "milestone"), 100)).toEqual({ label: "Milestone meeting", href: "/meetings/150", isCelebration: false });
    expect(meetingBadge(m(120, "contest"), 100)).toEqual({ label: "Contest", href: "/meetings/120", isCelebration: false });
    expect(meetingBadge(m(105, "regular"), 100)).toEqual({ label: "Club meeting", href: "/meetings/105", isCelebration: false });
  });
});

describe("awards filter (P5, W4)", () => {
  it("reads ?type= and treats anything else as all", () => {
    expect(parseAwardType("meeting")).toBe("meeting_award");
    expect(parseAwardType("contest")).toBe("contest");
    expect(parseAwardType("pathways")).toBe("pathways");
    expect(parseAwardType(undefined)).toBeNull();
    expect(parseAwardType("evil")).toBeNull();
  });
});

describe("ExCom order (P7)", () => {
  it("knows the standard roles and their short names", () => {
    expect(roleRank("President")).toBe(0);
    expect(roleRank("VPE")).toBe(1);
    expect(roleRank("vice president membership")).toBe(2);
    expect(roleRank("V.P.P.R.")).toBe(3);
    expect(roleRank("Sergeant at Arms")).toBe(6);
    expect(roleRank("Immediate Past President")).toBe(7);
    expect(roleRank("Club Coach")).toBe(8);
  });

  it("orders officers by the standard order whatever the sort order, newest term first", () => {
    const row = (term: string, role: string, sort: number) => ({
      term_label: term,
      role,
      sort_order: sort,
      starts_on: null,
      ends_on: null,
      person_id: role,
      full_name: `${role} Test`,
      photo_path: null,
      phone: null,
      email: null,
      note: role === "Secretary" ? "Taught me to keep notes.\nAnd to listen." : null,
    });
    const terms = excomTerms([
      row("2025-26", "President", 0),
      row("2026-27", "Treasurer", 0),
      row("2026-27", "Immediate Past President", 1),
      row("2026-27", "President", 9),
      row("2026-27", "Vice President Public Relations", 2),
      row("2026-27", "Secretary", 3),
      row("2026-27", "Sergeant at Arms", 4),
      row("2026-27", "Vice President Education", 5),
      row("2026-27", "Vice President Membership", 6),
    ]);
    expect(terms.map((t) => t.termLabel)).toEqual(["2026-27", "2025-26"]);
    expect(terms[0].officers.map((o) => o.role)).toEqual([
      "President",
      "Vice President Education",
      "Vice President Membership",
      "Vice President Public Relations",
      "Secretary",
      "Treasurer",
      "Sergeant at Arms",
      "Immediate Past President",
    ]);
    expect(terms[0].officers.find((o) => o.role === "Secretary")?.note).toBe("Taught me to keep notes.\nAnd to listen.");
    expect(terms[0].officers.find((o) => o.role === "Treasurer")?.note).toBeNull();
  });
});

describe("half-year terms", () => {
  const row = (term: string, role: string, name: string) => ({
    term_label: term,
    role,
    sort_order: 0,
    starts_on: null,
    ends_on: null,
    person_id: name,
    full_name: name,
    photo_path: null,
    phone: null,
    email: null,
    note: null,
  });

  it("knows a program year from a half-year term, and refuses anything else", () => {
    for (const ok of ["2026-27", "2099-00", "2026-07", "2027-01"]) expect(isTermLabel(ok), ok).toBe(true);
    for (const bad of ["2026-28", "2026-02", "2026-12", "2026", "Jan 2027", "2027-1", "2027-01 ", ""]) expect(isTermLabel(bad), bad).toBe(false);
  });

  it("names a half-year term in words and leaves a program year as it is", () => {
    expect(termName("2026-27")).toBe("2026-27");
    expect(termName("2026-07")).toBe("July to December 2026");
    expect(termName("2027-01")).toBe("January to July 2027");
    expect(termName("something else")).toBe("something else");
  });

  it("puts the newest term first when half-year terms and program years are mixed", () => {
    const labels = ["2026-07", "2027-01", "2025-26", "2027-07", "2026-27", "2027-28", "2028-01"];
    expect(excomTerms(labels.map((l) => row(l, "President", `President ${l} Test`))).map((t) => t.termLabel)).toEqual([
      "2028-01",
      "2027-28",
      "2027-07",
      "2027-01",
      "2026-27",
      "2026-07",
      "2025-26",
    ]);
  });

  it("lists one person under each role they hold in the same term, and keeps the outgoing team as the earlier term", () => {
    const terms = excomTerms([
      row("2027-01", "Immediate Past President", "Two Roles Test"),
      row("2027-01", "President", "New President Test"),
      row("2027-01", "Vice President Education", "Two Roles Test"),
      row("2026-07", "President", "Two Roles Test"),
    ]);
    expect(terms[0].officers.map((o) => `${o.role}: ${o.name}`)).toEqual([
      "President: New President Test",
      "Vice President Education: Two Roles Test",
      "Immediate Past President: Two Roles Test",
    ]);
    expect(terms[1]).toMatchObject({ termLabel: "2026-07", officers: [{ role: "President", name: "Two Roles Test" }] });
  });
});

describe("presidentPortrait: the President's photo from the newest term (L4)", () => {
  const CLUB = "Pallikaranai Toastmasters Club";
  const officer = (over: Partial<Officer>): Officer => ({
    role: "President",
    name: "President Test",
    photoPath: "public-media/people/president.jpg",
    phone: null,
    email: null,
    sortOrder: 0,
    note: null,
    ...over,
  });
  const term = (termLabel: string, officers: Officer[]): OfficerTerm => ({ termLabel, officers });

  it("is the photo of the person who holds President in the newest term, with alt text naming them", () => {
    const terms = [
      term("2026-27", [officer({}), officer({ role: "Secretary", name: "Secretary Test", photoPath: "public-media/people/sec.jpg" })]),
      term("2025-26", [officer({ name: "Older President Test", photoPath: "public-media/people/old.jpg" })]),
    ];
    expect(presidentPortrait(terms, CLUB, "President Test")).toEqual({
      photoPath: "public-media/people/president.jpg",
      alt: "President Test, President of Pallikaranai Toastmasters Club",
    });
  });

  it("is nothing when the President has no public photo (the door sends no path without photo consent)", () => {
    expect(presidentPortrait([term("2026-27", [officer({ photoPath: null })])], CLUB, "President Test")).toBeNull();
  });

  it("is never an older term's President, nor another officer's photo", () => {
    const terms = [
      term("2026-27", [officer({ role: "Secretary", name: "Secretary Test", photoPath: "public-media/people/sec.jpg" })]),
      term("2025-26", [officer({ name: "Older President Test", photoPath: "public-media/people/old.jpg" })]),
    ];
    expect(presidentPortrait(terms, CLUB, "President Test")).toBeNull();
    expect(presidentPortrait([], CLUB, "President Test")).toBeNull();
  });

  it("is only the photo of the person named with the message, so it never contradicts the printed name", () => {
    // newest term has no shown officer, an older term's President is shown: the door's first term is the old one
    const onlyOld = [term("2025-26", [officer({ name: "Older President Test", photoPath: "public-media/people/old.jpg" })])];
    expect(presidentPortrait(onlyOld, CLUB, "Current President Test")).toBeNull();
    // a President-elect entered early in a newer term
    const elect = [term("2027-28", [officer({ name: "Elect President Test", photoPath: "public-media/people/elect.jpg" })])];
    expect(presidentPortrait(elect, CLUB, "Current President Test")).toBeNull();
    // the same person, spelt with other spacing or case, still matches
    expect(presidentPortrait(onlyOld, CLUB, "  older  president TEST ")?.photoPath).toBe("public-media/people/old.jpg");
    // no name with the message: no photo
    expect(presidentPortrait(onlyOld, CLUB, null)).toBeNull();
    expect(presidentPortrait(onlyOld, CLUB, undefined)).toBeNull();
  });

  it("never uses a private file", () => {
    expect(presidentPortrait([term("2026-27", [officer({ photoPath: "private-media/people/p.jpg" })])], CLUB, "President Test")).toBeNull();
  });
});

describe("testimonialRoles: an officer's role under their quote", () => {
  const officer = (over: Partial<Officer>): Officer => ({
    role: "Immediate Past President",
    name: "Quote Officer Test",
    photoPath: null,
    phone: null,
    email: null,
    sortOrder: 0,
    note: null,
    ...over,
  });
  const quotes = (names: string[]) => ({ isPlaceholder: false, items: names.map((name) => ({ name, quote: "Hello", photoPath: null })) });

  it("adds the role the person holds in the newest term, matching the name loosely", () => {
    const terms = [{ termLabel: "2026-27", officers: [officer({})] }];
    const out = testimonialRoles(quotes(["  quote officer TEST ", "Member Test"]), terms);
    expect(out.items.map((i) => i.role)).toEqual(["Immediate Past President", null]);
  });

  it("never uses an older term's role, and leaves placeholders alone", () => {
    const terms = [
      { termLabel: "2026-27", officers: [officer({ name: "Someone Else Test", role: "President" })] },
      { termLabel: "2025-26", officers: [officer({ role: "President" })] },
    ];
    expect(testimonialRoles(quotes(["Quote Officer Test"]), terms).items[0]?.role).toBeNull();
    expect(testimonialRoles(quotes(["Quote Officer Test"]), []).items[0]?.role).toBeNull();
    const placeholder = { isPlaceholder: true, items: [{ name: "Quote Officer Test", quote: "Hi" }] };
    expect(testimonialRoles(placeholder, [{ termLabel: "2026-27", officers: [officer({})] }])).toBe(placeholder);
  });
});

describe("testimonialLine: the line under the name", () => {
  it("is the ExCom role, then the club's own line, joined by a dot; nothing when neither", () => {
    expect(testimonialLine({ role: "Treasurer", byline: "Founding member" })).toBe("Treasurer · Founding member");
    expect(testimonialLine({ role: "Treasurer", byline: null })).toBe("Treasurer");
    expect(testimonialLine({ role: null, byline: "Founding member" })).toBe("Founding member");
    expect(testimonialLine({})).toBeNull();
    expect(testimonialLine({ role: " ", byline: "" })).toBeNull();
  });
});

// W2: consent, through the fake doors -------------------------------------------

const PUB = id(1);
const HIDDEN = id(2);
const M = { past: id(10), draft: id(11) };

function fakeState(): Partial<FakeState> {
  return {
    people: [
      {
        id: PUB,
        full_name: "Shown Person Test",
        bio: null,
        photo_path: "public-media/people/shown.jpg",
        phone: "+91 90000 00051",
        email: "shown.test@example.com",
        consent_profile: true,
        consent_photo: false,
        consent_phone: true,
        consent_email: false,
      },
      {
        id: HIDDEN,
        full_name: "Hidden Person Test",
        bio: null,
        photo_path: null,
        phone: "+91 90000 00052",
        email: "hidden.test@example.com",
        consent_profile: false,
        consent_photo: true,
        consent_phone: true,
        consent_email: true,
      },
    ],
    meetings: [
      { id: M.past, number: 90, title: "Meeting #90", theme: "Courage", starts_at: "2026-11-01T10:30:00.000Z", ends_at: "2026-11-01T12:30:00.000Z", status: "published", kind: "regular", venue_override: null, agenda: [{ time: "4:00 PM", item: "Opening", who: "Sergeant at Arms" }, { time: "", item: "", who: "x" }], recap: "A good day." },
      { id: M.draft, number: 91, title: "Meeting #91", theme: null, starts_at: "2026-11-08T10:30:00.000Z", ends_at: null, status: "draft", kind: "regular", venue_override: null, agenda: [] },
    ],
    awards: [
      { id: id(20), person_id: PUB, meeting_id: M.past, category: "meeting_award", title: "Best Speaker", awarded_on: "2026-11-01", published: true },
      { id: id(21), person_id: HIDDEN, meeting_id: M.past, category: "meeting_award", title: "Best Evaluator", awarded_on: "2026-11-01", published: true },
    ],
    officer_terms: [
      { id: id(30), person_id: PUB, role: "President", term_label: "2026-27", starts_on: null, ends_on: null, sort_order: 0, note: "Leading taught me patience.\nThank you." },
      { id: id(31), person_id: HIDDEN, role: "Secretary", term_label: "2026-27", starts_on: null, ends_on: null, sort_order: 1, note: "Hidden officer note" },
    ],
    meeting_guests: [
      { meeting_id: M.past, person_id: PUB, role_label: "Club Mentor", sort_order: 0, message: "Well done, PTC!\nOn to the next 100." },
      { meeting_id: M.past, person_id: HIDDEN, role_label: "District Director", sort_order: 1, message: "Hidden leader message" },
    ],
    testimonials: [
      { id: id(40), person_id: PUB, quote: "Shown quote", consent: true, published: true, sort_order: 0 },
      { id: id(41), person_id: HIDDEN, quote: "Hidden quote", consent: true, published: true, sort_order: 1 },
    ],
  };
}

describe("W2 consent through the read doors", () => {
  beforeEach(() => {
    reader.current = new FakeFormsBackend({ store: new FakeStore(null, fakeState()), gateSecret: "x" });
  });

  it("wall of fame: a person with consent_profile off never appears", async () => {
    const awards = await getAwards();
    expect(awards.map((a) => a.personName)).toEqual(["Shown Person Test"]);
    expect(JSON.stringify(awards)).not.toContain("Hidden Person Test");
  });

  it("excom: hidden people never appear; phone shows only with its switch, email and photo stay hidden", async () => {
    const [term] = await getExcom();
    expect(term.officers).toEqual([
      { role: "President", name: "Shown Person Test", photoPath: null, phone: "+91 90000 00051", email: null, sortOrder: 0, note: "Leading taught me patience.\nThank you." },
    ]);
    expect(JSON.stringify(term)).not.toContain("Hidden officer note");
  });

  it("President's photo: only when the President's person agreed to be shown and to their photo (L4)", async () => {
    const CLUB = "Pallikaranai Toastmasters Club";
    // photo consent off: the door sends no photo, so there is none
    expect(presidentPortrait(await getExcom(), CLUB, "Shown Person Test")).toBeNull();
    const state = fakeState();
    state.people![0].consent_photo = true;
    reader.current = new FakeFormsBackend({ store: new FakeStore(null, state), gateSecret: "x" });
    expect(presidentPortrait(await getExcom(), CLUB, "Shown Person Test")).toEqual({ photoPath: "public-media/people/shown.jpg", alt: `Shown Person Test, President of ${CLUB}` });
    // the person switched off: no photo (and no officer at all)
    state.people![0].consent_profile = false;
    reader.current = new FakeFormsBackend({ store: new FakeStore(null, state), gateSecret: "x" });
    expect(presidentPortrait(await getExcom(), CLUB, "Shown Person Test")).toBeNull();
  });

  it("recap: the leaders' messages of the meeting, only from people who agreed to be shown (L3)", async () => {
    const detail = await getMeetingDetail(90);
    expect(detail?.leaderMessages).toEqual([{ name: "Shown Person Test", role: "Club Mentor", message: "Well done, PTC!\nOn to the next 100.", photoPath: null }]);
    expect(JSON.stringify(detail)).not.toContain("Hidden");
  });

  it("testimonials: a hidden person's quote never appears", async () => {
    const t = await getHomeTestimonials();
    expect(t).toEqual({ isPlaceholder: false, items: [{ name: "Shown Person Test", quote: "Shown quote", photoPath: null, byline: null }] });
  });

  it("recap: a published meeting has its agenda (who as typed) and recap; a draft or unknown number is not found", async () => {
    const detail = await getMeetingDetail(90);
    expect(detail).toMatchObject({ number: 90, theme: "Courage", recap: "A good day." });
    expect(detail?.agenda).toEqual([{ time: "4:00 PM", item: "Opening", who: "Sergeant at Arms" }]);
    expect(await getMeetingDetail(91)).toBeNull();
    expect(await getMeetingDetail(12345)).toBeNull();
  });

  it("FAQs come from the database once there are any; until then the seed with two answers", async () => {
    const seed = await getFaqs();
    expect(seed.filter((f) => !f.isPlaceholder).map((f) => f.question)).toEqual(["What happens at a meeting?", "When and where do you meet?"]);
    expect(seed.filter((f) => f.isPlaceholder)).toHaveLength(5);
    expect(seed.filter((f) => f.isPlaceholder).every((f) => f.answer === null)).toBe(true);
  });
});

describe("with no backend", () => {
  it("falls back to the seed: no awards, no officers, the seed meeting and journey", async () => {
    reader.current = null;
    expect(await getAwards()).toEqual([]);
    expect(await getExcom()).toEqual([]);
    expect((await getMeetingDetail(104))?.number).toBe(104);
    expect((await getMeetingDetail(104))?.leaderMessages).toEqual([]);
    expect(await getMeetingDetail(103)).toBeNull();
    expect((await getMilestones()).length).toBe(4);
  });
});
