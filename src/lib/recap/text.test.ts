import { describe, expect, it } from "vitest";
import { historyFromJson, recapFromJson } from "./parse";
import { attendanceLine, historySummary, historySummaryLine, pathwaysProgress, recapShareText } from "./text";
import type { MeetingRecap } from "./types";

const recap: MeetingRecap = recapFromJson({
  number: 106,
  title: "Meeting #106",
  theme: "Courage",
  starts_at: "2026-12-20T10:30:00+00:00",
  ends_at: "2026-12-20T12:30:00+00:00",
  ended: true,
  roles: [
    { role_name: "Toastmaster of the Day", kind: "tmod", display_name: "Asha Test", speech_title: null, name: "Asha Test" },
    { role_name: "Prepared Speaker 1", kind: "speech", display_name: null, speech_title: "Quiet Voices", name: "Chitra Hidden" },
    { role_name: "Evaluator 1", kind: "evaluator", display_name: "Guest", speech_title: null, name: "Nila Visitor" },
  ],
  winners: [
    { category: "best_evaluator", display_name: null, name: "Nila Visitor" },
    { category: "best_speaker", display_name: null, name: "Chitra Hidden" },
  ],
  attendance: { members: 14, guests: 5 },
  word: "Serendipity",
})!;

describe("recap texts", () => {
  it("WhatsApp uses full names, guests too", () => {
    const t = recapShareText(recap, "https://example.com/meetings/106", "whatsapp");
    expect(t).toContain("*Meeting #106 recap*");
    expect(t).toContain("Theme: Courage");
    expect(t).toContain("Best Prepared Speaker: Chitra Hidden");
    expect(t).toContain("Best Evaluator: Nila Visitor");
    expect(t).toContain('- Chitra Hidden: "Quiet Voices"');
    expect(t).toContain("Evaluator 1: Nila Visitor");
    expect(t).toContain("Word of the day: Serendipity");
    expect(t).toContain("We were 14 members and 5 guests.");
    expect(t).toContain("https://example.com/meetings/106");
    expect(t.indexOf("Best Prepared Speaker")).toBeLessThan(t.indexOf("Best Evaluator"));
  });
  it("LinkedIn names only people the public may see", () => {
    const t = recapShareText(recap, "https://example.com/meetings/106", "linkedin");
    expect(t).not.toMatch(/Chitra|Nila|\*/);
    expect(t).not.toContain("Best Prepared Speaker");
    expect(t).toContain('- Prepared Speaker 1: "Quiet Voices"');
    expect(t).toContain("Evaluator 1: Guest");
    expect(t).toContain("Toastmaster of the Day: Asha Test");
  });
  it("attendance line", () => {
    expect(attendanceLine({ members: 1, guests: 0 })).toBe("1 member");
    expect(attendanceLine({ members: 0, guests: 1 })).toBe("1 guest");
    expect(attendanceLine({ members: 0, guests: 0 })).toBeNull();
  });
});

describe("history summary", () => {
  const h = historyFromJson({
    roles: [
      { meeting_number: 106, meeting_date: "2026-12-20", title: null, role_name: "Prepared Speaker 1", kind: "speech", speech_title: "A", pathways_path: "Dynamic Leadership", pathways_level: 2, project: null },
      { meeting_number: 104, meeting_date: "2026-12-06", title: null, role_name: "Ice Breaker", kind: "ice_breaker", speech_title: "B", pathways_path: "dynamic leadership ", pathways_level: 1, project: null },
      { meeting_number: 100, meeting_date: "2026-11-22", title: null, role_name: "Timer", kind: "timer", speech_title: null, pathways_path: null, pathways_level: null, project: null },
      { meeting_number: null, meeting_date: "bad", role_name: "Timer" },
    ],
    attendance: [{ meeting_number: 106, meeting_date: "2026-12-20", checked_in_at: "2026-12-20T10:20:00Z" }],
    wins: [{ meeting_number: 106, meeting_date: "2026-12-20", category: "best_speaker" }, { meeting_number: 1, meeting_date: "2026-12-20", category: "nope" }],
    awards: [],
  })!;
  it("counts and words", () => {
    expect(historySummary(h)).toEqual({ meetings: 1, roles: 3, speeches: 2, awards: 1 });
    expect(historySummaryLine(historySummary(h))).toBe("1 meeting attended, 3 roles, 2 speeches, 1 award");
  });
  it("speeches by path, case and spaces ignored", () => {
    expect(pathwaysProgress(h)).toEqual([{ path: "Dynamic Leadership", highestLevel: 2, speeches: 2 }]);
  });
  it("no history for a login without a person", () => {
    expect(historyFromJson(null)).toBeNull();
    expect(recapFromJson(null)).toBeNull();
    expect(recapFromJson({ number: "x" })).toBeNull();
  });
});
