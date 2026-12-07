import { describe, expect, it } from "vitest";
import { countdownAt, minuteIndex, phaseAt } from "./state";

const START = Date.parse("2026-12-13T10:15:00.000Z"); // 3:45 PM India time
const END = Date.parse("2026-12-13T12:30:00.000Z"); // 6:00 PM India time
const at = (iso: string) => Date.parse(iso);

describe("phaseAt (H1, H2)", () => {
  it("is before until 3:45 PM India time on 13 Dec", () => {
    expect(phaseAt(at("2026-12-02T05:30:00Z"), START, END)).toBe("before");
    expect(phaseAt(at("2026-12-13T10:14:59.999Z"), START, END)).toBe("before");
  });

  it("is during from 3:45 PM until 6:00 PM", () => {
    expect(phaseAt(START, START, END)).toBe("during");
    expect(phaseAt(at("2026-12-13T12:29:59Z"), START, END)).toBe("during");
  });

  it("is after from 6:00 PM", () => {
    expect(phaseAt(END, START, END)).toBe("after");
    expect(phaseAt(at("2027-01-01T00:00:00Z"), START, END)).toBe("after");
  });
});

describe("countdownAt (H1, H8)", () => {
  it("splits the time left into days, hours and minutes", () => {
    // Wednesday 2 Dec, 11:00 AM India time
    expect(countdownAt(at("2026-12-02T05:30:00Z"), START)).toEqual({ days: 11, hours: 4, minutes: 45 });
    expect(countdownAt(at("2026-12-13T08:15:00Z"), START)).toEqual({ days: 0, hours: 2, minutes: 0 });
  });

  it("rounds part minutes up, so it never shows zero before the start", () => {
    expect(countdownAt(at("2026-12-13T10:14:30Z"), START)).toEqual({ days: 0, hours: 0, minutes: 1 });
    expect(countdownAt(at("2026-12-02T05:29:01Z"), START)).toEqual({ days: 11, hours: 4, minutes: 46 });
  });

  it("stops at zero", () => {
    expect(countdownAt(START, START)).toEqual({ days: 0, hours: 0, minutes: 0 });
    expect(countdownAt(END, START)).toEqual({ days: 0, hours: 0, minutes: 0 });
  });
});

describe("minuteIndex", () => {
  it("changes only on a whole minute", () => {
    expect(minuteIndex(at("2026-12-13T10:29:00Z"))).toBe(minuteIndex(at("2026-12-13T10:29:59.999Z")));
    expect(minuteIndex(at("2026-12-13T10:30:00Z"))).toBe(minuteIndex(at("2026-12-13T10:29:00Z")) + 1);
  });
});
