import { describe, expect, it } from "vitest";
import { indiaToUtc, utcToIndia } from "./times";

describe("India time and UTC (A5)", () => {
  it("stores 4:00 PM India time as 10:30 UTC", () => {
    expect(indiaToUtc("2026-12-20", "16:00")).toBe("2026-12-20T10:30:00.000Z");
  });
  it("moves to the previous UTC day for early morning India times", () => {
    expect(indiaToUtc("2026-12-20", "02:00")).toBe("2026-12-19T20:30:00.000Z");
  });
  it("shows a stored UTC time back as the India date and time", () => {
    expect(utcToIndia("2026-12-20T10:30:00.000Z")).toEqual({ date: "2026-12-20", time: "16:00" });
    expect(utcToIndia("2026-12-19T20:30:00+00:00")).toEqual({ date: "2026-12-20", time: "02:00" });
  });
  it("round trips every quarter hour of a day", () => {
    for (let m = 0; m < 24 * 60; m += 15) {
      const time = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      expect(utcToIndia(indiaToUtc("2027-03-01", time)!)).toEqual({ date: "2027-03-01", time });
    }
  });
  it("refuses dates and times that are not real", () => {
    expect(indiaToUtc("2026-02-30", "16:00")).toBeNull();
    expect(indiaToUtc("2026-12-20", "25:00")).toBeNull();
    expect(indiaToUtc("20-12-2026", "16:00")).toBeNull();
    expect(indiaToUtc("", "")).toBeNull();
  });
});
