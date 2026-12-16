import { describe, expect, it } from "vitest";
import {
  AGENDA_TEMPLATE,
  agendaShareText,
  agendaTimeText,
  buildAgenda,
  effectiveSegments,
  parseAgendaPlan,
  segmentShown,
  segmentTimes,
  speakerSlots,
  storedPlan,
  evaluatorSlots,
  type AgendaPlan,
  type AgendaSlot,
  type PlanSegment,
} from "./agenda";
import { EMPTY_DETAILS, type RoleDetails } from "./site-booking";

// 15:45 India time on Sunday 7 March 2027.
const STARTS = "2027-03-07T10:15:00.000Z";
const iso = (indiaHhMm: string) => new Date(`2027-03-07T${indiaHhMm}:00.000+05:30`).toISOString();

let n = 0;
const slot = (roleName: string, name: string | null = null, booked = name !== null, details: Partial<RoleDetails> = {}): AgendaSlot => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  roleName,
  booked,
  name,
  details: { ...EMPTY_DETAILS, ...details },
});
const item = (agenda: ReturnType<typeof buildAgenda>, key: string) => agenda.items.find((i) => i.key === key);

describe("the segment template (T360 agenda of Meeting #104)", () => {
  it("has the 17 segments in order with their minutes", () => {
    expect(AGENDA_TEMPLATE.map((s) => [s.key, s.minutes])).toEqual([
      ["meet_greet", 15],
      ["call_to_order", 5],
      ["presiding_address", 5],
      ["tmod_opening", 5],
      ["ge_opening", 5],
      ["tag_team", 5],
      ["educational", 10],
      ["prepared_speeches", 30],
      ["table_topics", 20],
      ["evaluations", 15],
      ["timer_report", 2],
      ["ah_counter_report", 2],
      ["grammarian_report", 2],
      ["ge_feedback", 5],
      ["tmod_closing", 5],
      ["voting", 10],
      ["awards", 10],
    ]);
    expect(AGENDA_TEMPLATE.every((s) => s.title.length > 0 && s.description.length > 0)).toBe(true);
  });
});

describe("buildAgenda", () => {
  it("scenario 1: a meeting at 15:45 has Call to Order at 16:00 to 16:05", () => {
    const agenda = buildAgenda({ startsAt: STARTS, slots: [slot("Sergeant at Arms", "Kavi Example")], plan: null });
    expect(agenda.items[0]).toMatchObject({ key: "meet_greet", startsAt: iso("15:45"), endsAt: iso("16:00"), people: [{ role: null, name: "Everyone" }] });
    const call = item(agenda, "call_to_order")!;
    expect(call).toMatchObject({ title: "Call to Order", startsAt: iso("16:00"), endsAt: iso("16:05"), people: [{ role: "Sergeant at Arms", name: "Kavi Example" }] });
    expect(agendaTimeText(call)).toBe("4:00 PM to 4:05 PM");
  });

  it("scenario 2: Table Topics at 25 minutes moves every later segment 5 minutes", () => {
    const slots = [slot("Educational Speaker", "Kavi Example")];
    const before = buildAgenda({ startsAt: STARTS, slots, plan: null });
    const plan: AgendaPlan = { segments: effectiveSegments(null).map((s) => (s.key === "table_topics" ? { ...s, minutes: 25 } : s)), pairings: [] };
    const after = buildAgenda({ startsAt: STARTS, slots, plan });
    const at = (a: typeof before, key: string) => Date.parse(item(a, key)!.startsAt);
    for (const key of ["meet_greet", "tag_team", "prepared_speeches", "table_topics"]) expect(at(after, key)).toBe(at(before, key));
    expect(Date.parse(item(after, "table_topics")!.endsAt) - Date.parse(item(before, "table_topics")!.endsAt)).toBe(5 * 60_000);
    for (const key of ["evaluations", "timer_report", "voting", "awards"]) expect(at(after, key) - at(before, key)).toBe(5 * 60_000);
  });

  it("skips a segment whose minutes are not a whole number from 1 to 120 (a cleared box while editing)", () => {
    const slots = [slot("Educational Speaker", "Kavi Example")];
    const plan: AgendaPlan = { segments: effectiveSegments(null).map((s) => (s.key === "table_topics" ? { ...s, minutes: Number.NaN } : s)), pairings: [] };
    const agenda = buildAgenda({ startsAt: STARTS, slots, plan });
    expect(item(agenda, "table_topics")).toBeUndefined();
    expect(item(agenda, "evaluations")).toBeDefined();
  });

  it("scenario 3: Prepared Speaker 1 is paired with Evaluator 1, with the speech details", () => {
    const ps1 = slot("Prepared Speaker 1", "Asha Example", true, {
      speechTitle: "The Long Road",
      pathwaysPath: "Presentation Mastery",
      pathwaysLevel: 2,
      project: "Ice Breaker",
      minutesMin: 4,
      minutesMax: 6,
    });
    const ev1 = slot("Evaluator 1", "Ravi Example");
    const agenda = buildAgenda({ startsAt: STARTS, slots: [ev1, ps1], plan: null });
    const speech = {
      speakerSlotId: ps1.id,
      speakerRole: "Prepared Speaker 1",
      speaker: "Asha Example",
      title: "The Long Road",
      path: "Presentation Mastery",
      level: 2,
      project: "Ice Breaker",
      minutesText: "4 to 6 minutes",
      evaluatorSlotId: ev1.id,
      evaluatorRole: "Evaluator 1",
      evaluator: "Ravi Example",
    };
    expect(item(agenda, "prepared_speeches")!.speeches).toEqual([speech]);
    expect(item(agenda, "evaluations")!.speeches).toEqual([speech]);
  });

  it("scenario 4: with the Educational Speaker open the segment is hidden and takes no time", () => {
    const agenda = buildAgenda({ startsAt: STARTS, slots: [slot("Educational Speaker"), slot("Keynote Speaker")], plan: null });
    expect(item(agenda, "educational")).toBeUndefined();
    expect(item(agenda, "prepared_speeches")!.startsAt).toBe(item(agenda, "tag_team")!.endsAt);
    const booked = buildAgenda({ startsAt: STARTS, slots: [slot("Educational Speaker"), slot("Keynote Speaker", "Kavi Example", true, { speechTitle: "Why We Speak" })], plan: null });
    expect(item(booked, "educational")!.people).toEqual([{ role: "Keynote Speaker", name: "Kavi Example" }]);
    expect(item(booked, "educational")!.notes).toEqual([{ label: "Keynote Speaker's title", text: "Why We Speak" }]);
  });

  it("scenario 5: a booked person without a public name shows as Member; open roles show Open", () => {
    const agenda = buildAgenda({ startsAt: STARTS, slots: [slot("Timer", null, true), slot("Ah Counter")], plan: null });
    expect(item(agenda, "tag_team")!.people).toEqual([
      { role: "Timer", name: "Member" },
      { role: "Ah Counter", name: "Open" },
      { role: "Grammarian", name: "Open" },
    ]);
    expect(item(agenda, "timer_report")!.people).toEqual([{ role: "Timer", name: "Member" }]);
  });

  it("orders speakers Prepared Speakers then Ice Breakers, only booked ones, each with the next evaluator", () => {
    const slots = [
      slot("Ice Breaker Speech 1", "Ice One"),
      slot("Prepared Speaker 2", "Prep Two"),
      slot("Prepared Speaker 1"),
      slot("Prepared Speaker 3", "Prep Three"),
      slot("Evaluator 2", "Eval Two"),
      slot("Evaluator 1", "Eval One"),
      slot("Evaluator 3"),
    ];
    const agenda = buildAgenda({ startsAt: STARTS, slots, plan: null });
    expect(item(agenda, "prepared_speeches")!.speeches.map((s) => [s.speaker, s.evaluator])).toEqual([
      ["Prep Two", "Eval One"],
      ["Prep Three", "Eval Two"],
      ["Ice One", "Open"],
    ]);
    expect(speakerSlots(slots).map((s) => s.roleName)).toEqual(["Prepared Speaker 1", "Prepared Speaker 2", "Prepared Speaker 3", "Ice Breaker Speech 1"]);
    expect(evaluatorSlots(slots).map((s) => s.roleName)).toEqual(["Evaluator 1", "Evaluator 2", "Evaluator 3"]);
  });

  it("an admin's pairing comes first; the rest pair by order; a pairing to an open or missing slot is ignored", () => {
    const ps1 = slot("Prepared Speaker 1", "Prep One");
    const ps2 = slot("Prepared Speaker 2", "Prep Two");
    const ev1 = slot("Evaluator 1", "Eval One");
    const ev2 = slot("Evaluator 2", "Eval Two");
    const ev3 = slot("Evaluator 3");
    const plan: AgendaPlan = {
      segments: [],
      pairings: [
        { speaker: ps1.id, evaluator: ev2.id },
        { speaker: ps2.id, evaluator: ev3.id },
        { speaker: "00000000-0000-4000-8000-999999999999", evaluator: ev1.id },
      ],
    };
    const agenda = buildAgenda({ startsAt: STARTS, slots: [ps1, ps2, ev1, ev2, ev3], plan });
    expect(item(agenda, "prepared_speeches")!.speeches.map((s) => [s.speaker, s.evaluator])).toEqual([
      ["Prep One", "Eval Two"],
      ["Prep Two", "Eval One"],
    ]);
  });

  it("shows the TMOD's theme (else the meeting's) and the Grammarian's word, idiom and quote", () => {
    const slots = [slot("Toastmaster of the Day", "Tmod Example", true, { theme: "Courage" }), slot("Grammarian", "Guest", true, { word: "Serendipity", idiom: "Break the ice", quote: "Speak to be heard" })];
    const agenda = buildAgenda({ startsAt: STARTS, theme: "Meeting theme", slots, plan: null });
    expect(item(agenda, "tmod_opening")!.notes).toEqual([{ label: "Theme", text: "Courage" }]);
    expect(item(agenda, "tag_team")!.notes).toEqual([
      { label: "Word of the day", text: "Serendipity" },
      { label: "Idiom", text: "Break the ice" },
      { label: "Quote", text: "Speak to be heard" },
    ]);
    expect(item(buildAgenda({ startsAt: STARTS, theme: "Meeting theme", slots: [], plan: null }), "tmod_opening")!.notes).toEqual([{ label: "Theme", text: "Meeting theme" }]);
  });

  it("follows the admin's order, hidden segments and custom segments", () => {
    const segments = effectiveSegments(null).filter((s) => s.key !== "voting");
    const plan: AgendaPlan = {
      segments: [
        { key: "custom", title: "Club business", who: "Secretary", minutes: 5, hidden: false },
        ...segments.map((s) => (s.key === "meet_greet" ? { ...s, hidden: true } : s)),
        { key: "voting", minutes: 10, hidden: false },
      ],
      pairings: [],
    };
    const agenda = buildAgenda({ startsAt: STARTS, slots: [], plan });
    expect(agenda.items[0]).toMatchObject({ key: "custom", title: "Club business", people: [{ role: null, name: "Secretary" }], startsAt: iso("15:45"), endsAt: iso("15:50") });
    expect(item(agenda, "meet_greet")).toBeUndefined();
    expect(agenda.items[1]).toMatchObject({ key: "call_to_order", startsAt: iso("15:50") });
    expect(agenda.items.at(-1)!.key).toBe("voting");
  });

  it("adds a template segment a saved plan lacks at the end, so nothing silently disappears", () => {
    const plan: AgendaPlan = { segments: effectiveSegments(null).filter((s) => s.key !== "awards"), pairings: [] };
    expect(effectiveSegments(plan).at(-1)).toEqual({ key: "awards", minutes: 10, hidden: false });
    expect(effectiveSegments({ segments: [], pairings: [] })).toEqual(effectiveSegments(null));
  });
});

describe("storedPlan and segmentShown", () => {
  it("a plan that is just the template is stored as no plan (the template)", () => {
    expect(storedPlan({ segments: effectiveSegments(null), pairings: [] })).toBeNull();
    expect(storedPlan({ segments: [], pairings: [] })).toBeNull();
    const changed: AgendaPlan = { segments: effectiveSegments(null).map((s) => (s.key === "voting" ? { ...s, hidden: true } : s)), pairings: [] };
    expect(storedPlan(changed)).toEqual(changed);
    const paired: AgendaPlan = { segments: effectiveSegments(null), pairings: [{ speaker: "a", evaluator: "b" }] };
    expect(storedPlan(paired)).toEqual({ segments: [], pairings: paired.pairings });
  });

  it("gives each editor row its times, or null when it does not show", () => {
    const segs: PlanSegment[] = [
      { key: "meet_greet", minutes: 15, hidden: false },
      { key: "voting", minutes: 10, hidden: true },
      { key: "awards", minutes: 0, hidden: false },
      { key: "call_to_order", minutes: 5, hidden: false },
    ];
    expect(segmentTimes(STARTS, segs, [])).toEqual([{ startsAt: iso("15:45"), endsAt: iso("16:00") }, null, null, { startsAt: iso("16:00"), endsAt: iso("16:05") }]);
  });

  it("says whether a segment shows: not when hidden, Educational / Keynote only when booked", () => {
    expect(segmentShown({ key: "voting", minutes: 10, hidden: true }, [])).toBe(false);
    expect(segmentShown({ key: "educational", minutes: 10, hidden: false }, [slot("Educational Speaker")])).toBe(false);
    expect(segmentShown({ key: "educational", minutes: 10, hidden: false }, [slot("Educational Speaker", "Kavi Example")])).toBe(true);
    expect(segmentShown({ key: "custom", title: "Club business", who: null, minutes: 5, hidden: false }, [])).toBe(true);
  });
});

describe("parseAgendaPlan", () => {
  const custom = { key: "custom", title: " Club   business ", who: "", minutes: 5, hidden: false };
  it("accepts a good plan, trimming custom text, blank who is none", () => {
    expect(parseAgendaPlan({ segments: [custom, { key: "timer_report", minutes: 3, hidden: true }], pairings: [] })).toEqual({
      ok: true,
      plan: { segments: [{ key: "custom", title: "Club business", who: null, minutes: 5, hidden: false }, { key: "timer_report", minutes: 3, hidden: true }], pairings: [] },
    });
    expect(parseAgendaPlan(null)).toEqual({ ok: true, plan: null });
  });

  it.each([
    ["an unknown key", { segments: [{ key: "karaoke", minutes: 5, hidden: false }], pairings: [] }],
    ["0 minutes", { segments: [{ key: "timer_report", minutes: 0, hidden: false }], pairings: [] }],
    ["121 minutes", { segments: [{ key: "timer_report", minutes: 121, hidden: false }], pairings: [] }],
    ["a template segment twice", { segments: [{ key: "awards", minutes: 5, hidden: false }, { key: "awards", minutes: 5, hidden: false }], pairings: [] }],
    ["a blank custom title", { segments: [{ ...custom, title: "  " }], pairings: [] }],
    ["a custom title over 80", { segments: [{ ...custom, title: "t".repeat(81) }], pairings: [] }],
    ["a format character", { segments: [{ ...custom, title: "Bad\u202etitle" }], pairings: [] }],
    ["a pairing that is not a slot id", { segments: [], pairings: [{ speaker: "x", evaluator: "y" }] }],
    ["no pairings", { segments: [] }],
    ["41 segments", { segments: Array.from({ length: 41 }, (_, i) => ({ ...custom, title: `Item ${i}` })), pairings: [] }],
  ])("refuses %s", (_name, value) => {
    expect(parseAgendaPlan(value).ok).toBe(false);
  });
});

describe("agendaShareText", () => {
  const slots = (names: "full" | "public") => [
    slot("Prepared Speaker 1", names === "full" ? "Asha Example" : null, true, { speechTitle: "The Long Road" }),
    slot("Evaluator 1", "Ravi Example"),
    slot("Toastmaster of the Day", "Tmod Example"),
  ];
  const args = { meetingNumber: 106, startsAt: STARTS, pageUrl: "https://example.test/meetings/106/agenda" };

  it("scenario 5: the WhatsApp text has full names; the LinkedIn text only public ones", () => {
    const whatsapp = agendaShareText({ ...args, agenda: buildAgenda({ startsAt: STARTS, slots: slots("full"), plan: null }), format: "whatsapp" });
    const linkedin = agendaShareText({ ...args, agenda: buildAgenda({ startsAt: STARTS, slots: slots("public"), plan: null }), format: "linkedin" });
    expect(whatsapp).toContain("*Agenda for Meeting #106*");
    expect(whatsapp).toContain("4:00 PM to 4:05 PM *Call to Order*");
    expect(whatsapp).toContain("Asha Example (Prepared Speaker 1): The Long Road. Evaluator: Ravi Example");
    expect(linkedin).toContain("Member (Prepared Speaker 1): The Long Road. Evaluator: Ravi Example");
    expect(linkedin).not.toContain("Asha");
    expect(linkedin).not.toContain("*");
    expect(linkedin).toContain(args.pageUrl);
    expect(whatsapp).toContain("Sunday, 7 March 2027");
  });
});
