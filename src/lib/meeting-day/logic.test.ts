import { describe, expect, it } from "vitest";
import {
  ahWhatsappText,
  checkInMessage,
  formatMmSs,
  parseMmSs,
  TIMER_DEFAULTS,
  timerColour,
  timerResult,
  timerWhatsappText,
} from "./logic";
import type { AhRow, TimerRow } from "./types";

describe("timerResult (30 seconds of grace each side)", () => {
  it.each([
    [209, "under"],
    [210, "within"],
    [300, "within"],
    [390, "within"],
    [391, "over"],
  ] as const)("%i seconds against 4:00 / 6:00 is %s", (duration, result) => {
    expect(timerResult(duration, 240, 360)).toBe(result);
  });
  it("speaker 1 runs 7:41 against a 7:00 red: Over (scenario 4)", () => {
    expect(timerResult(461, 300, 420)).toBe("over");
  });
  it("no time, no result", () => {
    expect(timerResult(null, 240, 360)).toBeNull();
  });
});

describe("default limits (spec, minutes)", () => {
  it("match the club's table", () => {
    expect(TIMER_DEFAULTS).toEqual({
      ice_breaker: [240, 300, 360],
      speech: [300, 360, 420],
      educational: [900, 1050, 1200],
      evaluator: [120, 150, 180],
      table_topics: [60, 90, 120],
      general_evaluator: [240, 300, 360],
    });
  });
});

describe("mm:ss", () => {
  it.each([
    ["7:41", 461],
    ["07:41", 461],
    [" 0:05 ", 5],
    ["17:30", 1050],
    ["7", 420],
    ["120:00", 7200],
  ])("parses %j as %i seconds", (text, seconds) => {
    expect(parseMmSs(text)).toBe(seconds);
  });
  it.each(["", "7:60", "7:5", "abc", "-1:00", "1:00:00", "7.41", "121:00"])("refuses %j", (text) => {
    expect(parseMmSs(text)).toBeNull();
  });
  it("formats seconds as m:ss", () => {
    expect(formatMmSs(461)).toBe("7:41");
    expect(formatMmSs(5)).toBe("0:05");
    expect(formatMmSs(1200)).toBe("20:00");
    expect(formatMmSs(0)).toBe("0:00");
  });
});

describe("timerColour: the card to raise", () => {
  it("none before green, then green, yellow, red at the limits", () => {
    const limits = { green: 300, yellow: 360, red: 420 };
    expect(timerColour(299, limits)).toBe("none");
    expect(timerColour(300, limits)).toBe("green");
    expect(timerColour(359, limits)).toBe("green");
    expect(timerColour(360, limits)).toBe("yellow");
    expect(timerColour(420, limits)).toBe("red");
    expect(timerColour(461, limits)).toBe("red");
  });
});

describe("checkInMessage: the guest matching outcome", () => {
  it.each([
    ["came", "Welcome, Priya. You're checked in. Thank you for registering."],
    ["came_again", "Welcome back, Priya. You're checked in."],
    ["new", "Welcome, Priya. You're checked in. Enjoy the meeting."],
    ["already", "You're already checked in."],
  ] as const)("%s", (outcome, text) => {
    expect(checkInMessage(outcome, "Priya Guesttest")).toBe(text);
  });
});

const row = (name: string, kind: TimerRow["kind"], duration: number | null, limits = TIMER_DEFAULTS[kind]): TimerRow => ({
  rowKey: `slot:${name}`,
  entryId: null,
  name,
  kind,
  greenSeconds: limits[0],
  yellowSeconds: limits[1],
  redSeconds: limits[2],
  durationSeconds: duration,
  result: timerResult(duration, limits[0], limits[2]),
  added: false,
});

describe("timerWhatsappText", () => {
  it("lists the timed rows with time and result, in order", () => {
    const text = timerWhatsappText(106, [row("Asha Testperson", "speech", 461), row("Nila Visitor", "ice_breaker", null), row("Kiran Evalguest", "evaluator", 150)]);
    expect(text).toBe(
      [
        "Timer's report, Meeting #106",
        "",
        "1. Asha Testperson (Prepared speech): 7:41, Over",
        "2. Kiran Evalguest (Evaluator): 2:30, Within",
        "",
        "Under: below green less 30 seconds. Over: above red plus 30 seconds.",
      ].join("\n"),
    );
  });
  it("says so when nothing is timed yet", () => {
    expect(timerWhatsappText(106, [row("Asha Testperson", "speech", null)])).toBe("Timer's report, Meeting #106\n\nNo times yet.");
  });
});

const ah = (name: string, counts: Partial<AhRow["counts"]>): AhRow => {
  const full = { ah: 0, um: 0, er: 0, so: 0, and: 0, like: 0, you_know: 0, repeat: 0, other: 0, ...counts };
  return { rowKey: `slot:${name}`, entryId: null, name, added: false, counts: { ...full, total: Object.values(full).reduce((a, b) => a + b, 0) } };
};

describe("ahWhatsappText", () => {
  it("totals per speaker with the words used, then the club total", () => {
    const text = ahWhatsappText(106, [ah("Asha Testperson", { ah: 3, um: 2 }), ah("Bala Placeholder", {}), ah("Chitra Hiddenname", { you_know: 1, repeat: 2 })]);
    expect(text).toBe(
      [
        "Ah-Counter's report, Meeting #106",
        "",
        "Asha Testperson: 5 (Ah 3, Um 2)",
        "Bala Placeholder: 0",
        "Chitra Hiddenname: 3 (You know 1, Repeat 2)",
        "",
        "Club total: 8",
      ].join("\n"),
    );
  });
});
