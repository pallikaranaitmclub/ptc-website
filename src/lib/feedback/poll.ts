import type { PublicRoom } from "./types";

/**
 * When the room page stops looking for the vote to open: voting can open
 * only up to 4 hours after the start, and the room's link works up to the
 * end of its window (windowEndsOn, India date). null when there is nothing
 * to wait for (voting already open or closed, not the meeting day yet, or
 * past either end).
 */
const POLL_MS = 10_000;
const AUTO_CLOSE_MS = 4 * 3_600_000;
const INDIA_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

type PollRoom = Pick<PublicRoom, "votingStatus" | "windowOpen" | "startsAt" | "windowEndsOn">;

export function pollUntil(room: PollRoom, now: Date): number | null {
  if (room.votingStatus !== "not_open" || !room.windowOpen) return null;
  const windowEnd = Date.parse(`${room.windowEndsOn}T00:00:00.000Z`) + DAY_MS - INDIA_OFFSET_MS;
  const until = Math.min(Date.parse(room.startsAt) + AUTO_CLOSE_MS, windowEnd);
  return now.getTime() < until ? until : null;
}

type PollDeps = {
  refresh: () => void;
  now: () => Date;
  isVisible: () => boolean;
  /** Subscribes to the page's visibility changes; returns the unsubscribe. */
  onVisibilityChange: (cb: () => void) => () => void;
};

/**
 * Refreshes every 10 seconds while the tab is visible and until pollUntil;
 * hidden, the timer stops, and showing the tab again refreshes at once and
 * starts it again. Returns the stop for the effect's cleanup.
 */
export function startRoomPoll(room: PollRoom, deps: PollDeps): () => void {
  const until = pollUntil(room, deps.now());
  if (until === null) return () => {};
  let timer: ReturnType<typeof setInterval> | null = null;
  const pause = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  const run = () => {
    if (timer === null) timer = setInterval(deps.refresh, POLL_MS);
  };
  let unsubscribe = () => {};
  const end = setTimeout(() => stop(), until - deps.now().getTime());
  const stop = () => {
    pause();
    clearTimeout(end);
    unsubscribe();
  };
  unsubscribe = deps.onVisibilityChange(() => {
    if (!deps.isVisible()) return pause();
    if (timer === null) {
      deps.refresh();
      run();
    }
  });
  if (deps.isVisible()) run();
  return stop;
}
