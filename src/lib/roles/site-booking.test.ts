import { describe, expect, it } from "vitest";
import { classifyRole } from "./roles";
import {
  ROLE_TEMPLATE,
  ROLE_DETAIL_LIMITS,
  missingTemplateRoles,
  siteBoardGroups,
  slotAction,
  slotKind,
  validateRoleDetails,
  type SlotDoorRow,
} from "./site-booking";
import { rolesCallText } from "./whatsapp";

const HOUR = 3600_000;
const STARTS = "2027-01-03T10:30:00.000Z";
const at = (hoursBefore: number) => new Date(Date.parse(STARTS) - hoursBefore * HOUR);

describe("the role template (T360 Meeting #105)", () => {
  it("has the 38 slots in the board's groups", () => {
    expect(ROLE_TEMPLATE).toHaveLength(38);
    expect(new Set(ROLE_TEMPLATE.map((n) => n.toLowerCase())).size).toBe(38);
    expect(ROLE_TEMPLATE.slice(0, 5)).toEqual(["Toastmaster of the Day", "General Evaluator", "Table Topics Master", "Presiding Officer", "Sergeant at Arms"]);
    expect(ROLE_TEMPLATE.filter((n) => n.startsWith("Table Topics Speaker"))).toHaveLength(12);
    expect(ROLE_TEMPLATE.filter((n) => n.startsWith("Evaluator"))).toHaveLength(5);
    expect(ROLE_TEMPLATE.filter((n) => n.startsWith("Ice Breaker Speech"))).toHaveLength(5);
    expect(classifyRole("Prepared Speaker 3").group).toBe("speakers");
    expect(classifyRole("Evaluator 5").group).toBe("evaluators");
  });

  it("lists only the template roles a meeting does not have yet (case and spaces ignored)", () => {
    const missing = missingTemplateRoles(["timer", "  Toastmaster   of the Day"]);
    expect(missing).toHaveLength(36);
    expect(missing).not.toContain("Timer");
    expect(missing).not.toContain("Toastmaster of the Day");
  });
});

describe("slotKind", () => {
  it.each([
    ["Prepared Speaker 3", "speech"],
    ["Ice Breaker Speech 2", "speech"],
    ["Educational Speaker", "speech"],
    ["Keynote Speaker", "speech"],
    ["Grammarian", "grammarian"],
    ["Toastmaster of the Day", "tmod"],
    ["Table Topics Speaker 12", "table_topics"],
    ["Timer", null],
    ["Evaluator 1", null],
  ])("%s is %s", (name, kind) => {
    expect(slotKind(name)).toBe(kind);
  });
});

describe("validateRoleDetails", () => {
  it("keeps only the fields of the role's kind, trimmed, blank as none", () => {
    const r = validateRoleDetails("speech", { speech_title: "  The   Long Road ", pathways_path: "Presentation Mastery", pathways_level: "3", project: "", minutes_min: "5", minutes_max: "7", word: "ignored" });
    expect(r).toEqual({
      ok: true,
      details: { speechTitle: "The Long Road", pathwaysPath: "Presentation Mastery", pathwaysLevel: 3, project: null, minutesMin: 5, minutesMax: 7, word: null, idiom: null, quote: null, theme: null },
    });
  });

  it("refuses long text, control characters, a bad level and minutes out of order", () => {
    const r = validateRoleDetails("speech", { speech_title: "x".repeat(ROLE_DETAIL_LIMITS.text + 1), pathways_path: "Bad\u202epath", pathways_level: "6", minutes_min: "8", minutes_max: "6" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.fieldErrors).sort()).toEqual(["minutes_max", "pathways_level", "pathways_path", "speech_title"]);
    const g = validateRoleDetails("grammarian", { word: "w".repeat(51), idiom: "Break the ice", quote: "" });
    expect(g.ok).toBe(false);
    if (!g.ok) expect(Object.keys(g.fieldErrors)).toEqual(["word"]);
    expect(validateRoleDetails("tmod", { theme: "Courage" })).toMatchObject({ ok: true, details: { theme: "Courage" } });
  });
});

describe("slotAction (scenario 4 and 8)", () => {
  const member = { signedIn: true, member: true } as const;
  it("a signed-out visitor sees Member login to book on an open slot", () => {
    expect(slotAction({ status: "open", mine: false, signedIn: false, member: false, blocked: false, startsAt: STARTS, now: at(48) })).toBe("login");
  });
  it("a member books an open slot, unless the one-role rule blocks it", () => {
    expect(slotAction({ status: "open", mine: false, ...member, blocked: false, startsAt: STARTS, now: at(48) })).toBe("book");
    expect(slotAction({ status: "open", mine: false, ...member, blocked: true, startsAt: STARTS, now: at(48) })).toBe("none");
  });
  it("withdraw until 24 hours before the start, then Ask the VPE", () => {
    expect(slotAction({ status: "booked", mine: true, ...member, blocked: false, startsAt: STARTS, now: at(25) })).toBe("withdraw");
    expect(slotAction({ status: "booked", mine: true, ...member, blocked: false, startsAt: STARTS, now: at(20) })).toBe("ask_vpe");
    expect(slotAction({ status: "booked", mine: true, ...member, blocked: false, startsAt: STARTS, now: at(24) })).toBe("ask_vpe");
  });
  it("nothing to do once the meeting has started, or on someone else's slot", () => {
    expect(slotAction({ status: "open", mine: false, ...member, blocked: false, startsAt: STARTS, now: at(0) })).toBe("none");
    expect(slotAction({ status: "booked", mine: true, ...member, blocked: false, startsAt: STARTS, now: at(-1) })).toBe("ask_vpe");
    expect(slotAction({ status: "booked", mine: false, ...member, blocked: false, startsAt: STARTS, now: at(48) })).toBe("none");
  });
});

describe("siteBoardGroups (scenarios 1 and 5)", () => {
  const rows: SlotDoorRow[] = [
    { slot_id: "s1", role_name: "Prepared Speaker 3", status: "booked", display_name: "Asha Example" },
    { slot_id: "s2", role_name: "Timer", status: "booked", display_name: null },
    { slot_id: "s3", role_name: "Table Topics Speaker 1", status: "open", display_name: null },
    { slot_id: "s4", role_name: "Toastmaster of the Day", status: "open", display_name: null },
  ];
  it("groups every slot like the T360 board, open extras included", () => {
    const groups = siteBoardGroups(rows);
    expect(groups.map((g) => g.group)).toEqual(["key", "speakers", "tag", "other"]);
    expect(groups.flatMap((g) => g.roles.map((r) => r.slot_id))).toEqual(["s4", "s1", "s2", "s3"]);
  });
});

describe("rolesCallText for website booking", () => {
  it("points to the website instead of T360", () => {
    const text = rolesCallText({ meetingNumber: 106, when: "Sunday", pageUrl: "https://example.org/meetings/106", roles: [{ role_name: "Timer", status: "open", display_name: null }], bookOn: "site" });
    expect(text.split("\n").at(-1)).toBe("👉 See the roles and book on the club website: https://example.org/meetings/106");
  });
});
