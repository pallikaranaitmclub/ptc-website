import { describe, expect, it } from "vitest";
import { boardRoles, classifyRole, cleanRoleText, GROUP_LABELS, groupBoard, openMainRoleCount, type BoardRole } from "./roles";

const r = (role_name: string, status: "open" | "booked" = "open", display_name: string | null = null): BoardRole => ({
  role_name,
  status,
  display_name,
});

describe("classifyRole", () => {
  it.each([
    ["Toastmaster of the Day", "key"],
    ["  toastmaster  of the   day ", "key"],
    ["TMOD", "key"],
    ["General Evaluator", "key"],
    ["Table Topics Master", "key"],
    ["Table Topic Master", "key"],
    ["Prepared Speaker 1", "speakers"],
    ["Prepared Speaker 3", "speakers"],
    ["Ice Breaker Speech 2", "speakers"],
    ["Icebreaker 1", "speakers"],
    ["Educational Speaker", "speakers"],
    ["Evaluator 1", "evaluators"],
    ["Speech Evaluator 4", "evaluators"],
    ["Timer", "tag"],
    ["Ah Counter", "tag"],
    ["Ah-Counter", "tag"],
    ["Grammarian", "tag"],
    ["Sergeant at Arms", "tag"],
    ["Presiding Officer", "tag"],
  ] as const)("%s is a main role in %s", (name, group) => {
    expect(classifyRole(name)).toEqual({ group, main: true, order: expect.any(Number), slot: expect.any(Number) });
  });

  it.each(["Table Topics Speaker 3", "Listener", "Quiz Master", "Guest Introducer", "Keynote speakers", "Something new"])(
    "%s is another role",
    (name) => {
      expect(classifyRole(name)).toMatchObject({ group: "other", main: false });
    },
  );
});

describe("boardRoles", () => {
  it("keeps main roles open or booked and other roles only when booked", () => {
    const shown = boardRoles([r("Timer"), r("Listener"), r("Quiz Master", "booked"), r("Table Topics Speaker 3")]);
    expect(shown.map((x) => x.role_name)).toEqual(["Timer", "Quiz Master"]);
  });

  it("with showOpenExtras keeps open other roles too, in their place, each role unchanged (the admin panel)", () => {
    const tts = r("Table Topics Speaker 3");
    const shown = boardRoles([tts, r("Listener"), r("Timer")], { showOpenExtras: true });
    expect(shown.map((x) => [x.role_name, x.status])).toEqual([
      ["Timer", "open"],
      ["Listener", "open"],
      ["Table Topics Speaker 3", "open"],
    ]);
    expect(boardRoles([r("Listener")], { showOpenExtras: false })).toEqual([]);
  });

  it("orders by group, then role, then slot number", () => {
    const shown = boardRoles([
      r("Evaluator 2"),
      r("Timer"),
      r("Prepared Speaker 10"),
      r("Prepared Speaker 2"),
      r("General Evaluator"),
      r("Toastmaster of the Day"),
      r("Ice Breaker Speech 1"),
      r("Evaluator 1"),
    ]);
    expect(shown.map((x) => x.role_name)).toEqual([
      "Toastmaster of the Day",
      "General Evaluator",
      "Prepared Speaker 2",
      "Prepared Speaker 10",
      "Ice Breaker Speech 1",
      "Evaluator 1",
      "Evaluator 2",
      "Timer",
    ]);
  });

  it("cleans role text: collapses spaces and drops control characters", () => {
    expect(boardRoles([r("Timer\n\u0007 extra", "booked", "A\tPerson")])[0]).toMatchObject({
      role_name: "Timer extra",
      display_name: "A Person",
    });
  });
});

describe("groupBoard", () => {
  it("returns non-empty groups in order with labels", () => {
    const groups = groupBoard([r("Timer"), r("Toastmaster of the Day", "booked", "Asha Example"), r("Listener", "booked")]);
    expect(groups.map((g) => g.label)).toEqual([GROUP_LABELS.key, GROUP_LABELS.tag, GROUP_LABELS.other]);
    expect(groups[0].roles[0]).toMatchObject({ display_name: "Asha Example", status: "booked" });
  });

  it("with showOpenExtras an open extra gets its Other roles group", () => {
    expect(groupBoard([r("Timer"), r("Listener")]).map((g) => g.group)).toEqual(["tag"]);
    expect(groupBoard([r("Timer"), r("Listener")], { showOpenExtras: true }).map((g) => g.group)).toEqual(["tag", "other"]);
  });
});

describe("openMainRoleCount", () => {
  it("counts open main roles and the main roles in total", () => {
    expect(openMainRoleCount([r("Timer"), r("Grammarian", "booked"), r("Listener")])).toEqual({ open: 1, total: 2 });
  });
});

describe("cleanRoleText", () => {
  it("trims, collapses whitespace and removes control characters", () => {
    expect(cleanRoleText("  a\r\n b\u0000c ")).toBe("a bc");
  });

  it("removes Unicode format characters: zero-width, marks, bidi embeddings, overrides and isolates", () => {
    const format = ["\u200b", "\u200c", "\u200d", "\u200e", "\u200f", "\u202a", "\u202b", "\u202c", "\u202d", "\u202e", "\u2066", "\u2067", "\u2068", "\u2069"];
    for (const ch of format) expect(cleanRoleText(`Ti${ch}mer`)).toBe("Timer");
    expect(cleanRoleText("\u202eTimer\u202c")).toBe("Timer");
  });
});
