import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pollUntil, startRoomPoll } from "./poll";

/**
 * The room page looks again every 10 seconds while voting has not opened, so
 * the names appear when the TMOD opens it. It stops for good once voting can
 * no longer open (4 hours after the start) or the room's window has ended,
 * and pauses while the tab is hidden.
 */

const room = { votingStatus: "not_open" as const, windowOpen: true, startsAt: "2026-12-13T05:00:00.000Z", windowEndsOn: "2026-12-20" };

describe("pollUntil", () => {
  it("is the start plus 4 hours while voting has not opened on the meeting day", () => {
    expect(pollUntil(room, new Date("2026-12-13T05:30:00.000Z"))).toBe(Date.parse("2026-12-13T09:00:00.000Z"));
  });

  it("is null once voting opened or closed, before the meeting day, at or after the 4 hours, or after the window", () => {
    const at = new Date("2026-12-13T05:30:00.000Z");
    expect(pollUntil({ ...room, votingStatus: "open" }, at)).toBeNull();
    expect(pollUntil({ ...room, votingStatus: "closed" }, at)).toBeNull();
    expect(pollUntil({ ...room, windowOpen: false }, at)).toBeNull();
    expect(pollUntil(room, new Date("2026-12-13T09:00:00.000Z"))).toBeNull();
    expect(pollUntil({ ...room, startsAt: "2026-12-25T05:00:00.000Z", windowEndsOn: "2026-12-20" }, new Date("2026-12-21T05:00:00.000Z"))).toBeNull();
  });
});

describe("startRoomPoll", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-13T08:59:00.000Z") }));
  afterEach(() => vi.useRealTimers());

  function page(visible = true) {
    let listener: (() => void) | null = null;
    const doc = {
      visible,
      isVisible: () => doc.visible,
      onVisibilityChange: (cb: () => void) => {
        listener = cb;
        return () => (listener = null);
      },
      fire: () => listener?.(),
      hasListener: () => listener !== null,
    };
    return doc;
  }

  it("refreshes every 10 seconds, and stops at the start plus 4 hours", () => {
    const doc = page();
    const refresh = vi.fn();
    startRoomPoll(room, { refresh, now: () => new Date(), isVisible: doc.isVisible, onVisibilityChange: doc.onVisibilityChange });
    vi.advanceTimersByTime(30_000);
    expect(refresh).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(10 * 60_000);
    const calls = refresh.mock.calls.length;
    expect(calls).toBeLessThanOrEqual(6); // 08:59:00 to 09:00:00
    vi.advanceTimersByTime(60 * 60_000);
    expect(refresh).toHaveBeenCalledTimes(calls);
    expect(vi.getTimerCount()).toBe(0);
    expect(doc.hasListener()).toBe(false);
  });

  it("pauses while the tab is hidden and resumes when it shows again", () => {
    vi.setSystemTime(new Date("2026-12-13T06:00:00.000Z"));
    const doc = page();
    const refresh = vi.fn();
    const stop = startRoomPoll(room, { refresh, now: () => new Date(), isVisible: doc.isVisible, onVisibilityChange: doc.onVisibilityChange });
    vi.advanceTimersByTime(10_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    doc.visible = false;
    doc.fire();
    expect(vi.getTimerCount()).toBe(1); // only the stop at the 4 hours
    vi.advanceTimersByTime(60_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    doc.visible = true;
    doc.fire();
    vi.advanceTimersByTime(10_000);
    expect(refresh).toHaveBeenCalledTimes(3); // once on showing again, then the interval
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("starts nothing when there is nothing to wait for", () => {
    const doc = page();
    startRoomPoll({ ...room, votingStatus: "open" }, { refresh: vi.fn(), now: () => new Date(), isVisible: doc.isVisible, onVisibilityChange: doc.onVisibilityChange });
    expect(vi.getTimerCount()).toBe(0);
    expect(doc.hasListener()).toBe(false);
  });
});
