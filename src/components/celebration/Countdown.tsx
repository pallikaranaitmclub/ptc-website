"use client";

import { useSyncExternalStore } from "react";
import { countdownAt, minuteIndex, type Countdown as CountdownValue } from "@/lib/celebration/state";
import { prefersReducedMotion, subscribeMinute, subscribeReducedMotion } from "./clock";

const UNITS = [
  ["days", "day", "days"],
  ["hours", "hour", "hours"],
  ["minutes", "minute", "minutes"],
] as const;

type Props = {
  startsAt: string;
  /** The value the server rendered, shown first and kept under reduced motion. */
  server: CountdownValue;
  labelledBy: string;
};

/**
 * Days, hours and minutes to the start. The server's value is in the HTML, so
 * nothing moves on load (fixed-size tiles, tabular digits). In the browser it
 * follows the visitor's clock and ticks once a minute, unless the visitor
 * prefers reduced motion: then it keeps the server's value.
 */
export function Countdown({ startsAt, server, labelledBy }: Props) {
  const reduced = useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => true);
  const minute = useSyncExternalStore(
    subscribeMinute,
    () => minuteIndex(Date.now()),
    () => null,
  );
  const value = reduced || minute === null ? server : countdownAt(minute * 60_000, Date.parse(startsAt));
  return (
    <div role="timer" aria-labelledby={labelledBy} className="grid max-w-md grid-cols-3 gap-3">
      {UNITS.map(([key, one, many]) => (
        // Left-aligned so a change of digits never moves the text (no layout shift).
        <div key={key} className="rounded-card border-b-4 border-happy-yellow bg-white px-3 pt-4 pb-3 text-left md:px-5">
          <span className="block font-heading text-[2.5rem] leading-none font-bold text-loyal-blue tabular-nums md:text-[3.5rem]">
            {value[key]}
          </span>
          <span className="mt-2 block text-small font-semibold text-ink"> {value[key] === 1 ? one : many} </span>
        </div>
      ))}
    </div>
  );
}
