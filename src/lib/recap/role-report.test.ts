import { describe, expect, it } from "vitest";
import { membersWithoutRole, roleMixLine, roleReportFromJson } from "./role-report";

const raw = {
  today: "2026-12-25", three_from: "2026-09-25", six_from: "2026-06-25",
  members: [
    { id: "a", name: "Asha Test", last_role_on: "2026-12-20", roles: [{ meeting_date: "2026-12-20", kind: "speech" }, { meeting_date: "2026-09-25", kind: "general_evaluator" }, { meeting_date: "2026-09-24", kind: null }] },
    { id: "b", name: "Bala Test", last_role_on: "2026-07-05", roles: [{ meeting_date: "2026-07-05", kind: "table_topics" }] },
    { id: "c", name: "Chitra Test", last_role_on: "2026-01-04", roles: [] },
    { id: "d", name: "", roles: [] },
  ],
  meetings: [
    { number: 105, meeting_date: "2026-12-20", has_roles: true },
    { number: 104, meeting_date: "2026-12-06", has_roles: false },
    { number: 85, meeting_date: "2026-07-12", has_roles: true },
  ],
  unlinked: [
    { t360_name: "Kavya  Unlinked", meeting_date: "2026-12-20" },
    { t360_name: "kavya unlinked", meeting_date: "2026-07-05" },
    { t360_name: null, meeting_date: "2026-07-05" },
  ],
};

describe("role report", () => {
  const r = roleReportFromJson(raw)!;
  it("counts 3 and 6 months, the first day included, most roles first", () => {
    expect(r.members.map((m) => [m.name, m.three, m.six])).toEqual([["Asha Test", 2, 3], ["Bala Test", 0, 1], ["Chitra Test", 0, 0]]);
    expect(r.members[0].mix).toEqual({ speeches: 1, evaluations: 1, tableTopics: 0, other: 1 });
  });
  it("lists who took none in 3 months, and marks who took none in 6", () => {
    expect(membersWithoutRole(r).map((m) => [m.name, m.sixToo, m.lastRoleOn])).toEqual([["Bala Test", false, "2026-07-05"], ["Chitra Test", true, "2026-01-04"]]);
  });
  it("says how many meetings have their roles on the website", () => {
    expect(r.coverage).toEqual({ three: { withRoles: 1, total: 2 }, six: { withRoles: 2, total: 3 } });
  });
  it("adds up a T360 name whatever its case and spaces, and keeps roles whose name was cleared", () => {
    expect(r.unlinked).toEqual([{ name: "Kavya Unlinked", three: 1, six: 2 }, { name: null, three: 0, six: 1 }]);
  });
  it("words the mix", () => {
    expect(roleMixLine({ speeches: 2, evaluations: 1, tableTopics: 0, other: 3 })).toBe("2 speeches, 1 evaluation, 3 other roles");
    expect(roleMixLine({ speeches: 0, evaluations: 0, tableTopics: 0, other: 0 })).toBe("");
  });
  it("is null when the door gave nothing usable", () => {
    expect(roleReportFromJson(null)).toBeNull();
    expect(roleReportFromJson({ members: [] })).toBeNull();
  });
});
