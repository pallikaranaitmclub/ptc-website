import { describe, expect, it } from "vitest";
import { TABLE_TOPICS } from "@/content/table-topics";
import { SIGNAL_TEXT, formatElapsed, randomTopicNumber, signalAt, topicNumberFrom } from "./practice";

describe("the Table Topics list", () => {
  it("has 50 different topics", () => {
    expect(TABLE_TOPICS).toHaveLength(50);
    expect(new Set(TABLE_TOPICS.map((t) => t.toLowerCase())).size).toBe(50);
  });

  it("keeps every topic under 15 words, as one plain sentence or question", () => {
    for (const t of TABLE_TOPICS) {
      expect(t.split(/\s+/).length, t).toBeLessThan(15);
      expect(t, t).toMatch(/^[A-Z][^\n]*[.?]$/);
      expect(t, t).toBe(t.trim());
    }
  });

  it("has no em or en dashes and no subjects the club keeps off the website", () => {
    const off =
      /[\u2013\u2014]|politic|election|party|government|minister|religio|god|temple|church|mosque|caste|money|salary|cricket|film|movie|actor|alcohol|drink|weapon|war\b|death|die\b/i;
    for (const t of TABLE_TOPICS) expect(t, t).not.toMatch(off);
  });
});

describe("timing signals: green at 1:00, amber at 1:30, red at 2:00", () => {
  it("has no card before one minute", () => {
    expect(signalAt(0)).toBe("none");
    expect(signalAt(59)).toBe("none");
  });

  it("turns green at 1:00, amber at 1:30 and red at 2:00, and stays red after", () => {
    expect(signalAt(60)).toBe("green");
    expect(signalAt(89)).toBe("green");
    expect(signalAt(90)).toBe("amber");
    expect(signalAt(119)).toBe("amber");
    expect(signalAt(120)).toBe("red");
    expect(signalAt(600)).toBe("red");
  });

  it("says each card in words, so colour is never the only signal", () => {
    expect(SIGNAL_TEXT.green).toBe("Green: you may finish");
    expect(SIGNAL_TEXT.amber).toBe("Amber");
    expect(SIGNAL_TEXT.red).toBe("Red: wrap up now");
    expect(SIGNAL_TEXT.none).toBe("No card yet");
  });
});

describe("formatElapsed", () => {
  it("shows minutes and seconds", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(9)).toBe("0:09");
    expect(formatElapsed(90)).toBe("1:30");
    expect(formatElapsed(754)).toBe("12:34");
  });

  it("never shows a negative or fractional time", () => {
    expect(formatElapsed(-3)).toBe("0:00");
    expect(formatElapsed(61.9)).toBe("1:01");
  });
});

describe("topic numbers (the link that works without JavaScript)", () => {
  it("reads ?topic=1 to ?topic=50", () => {
    expect(topicNumberFrom("1", 50)).toBe(1);
    expect(topicNumberFrom("50", 50)).toBe(50);
    expect(topicNumberFrom(["7", "8"], 50)).toBe(7);
  });

  it("ignores anything else", () => {
    for (const raw of [undefined, "", "0", "51", "-1", "1.5", "abc", "1e1", " 3"]) expect(topicNumberFrom(raw, 50), String(raw)).toBeNull();
  });

  it("picks a random topic, never the one on screen", () => {
    expect(randomTopicNumber(50, null, () => 0)).toBe(1);
    expect(randomTopicNumber(50, null, () => 0.9999)).toBe(50);
    expect(randomTopicNumber(50, 1, () => 0)).toBe(2);
    expect(randomTopicNumber(50, 50, () => 0.9999)).toBe(49);
    for (let i = 0; i < 200; i++) {
      const n = randomTopicNumber(50, 7);
      expect(n).not.toBe(7);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(50);
    }
  });
});
