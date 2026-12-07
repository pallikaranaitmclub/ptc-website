"use client";

import { useEffect, useState, type MouseEvent } from "react";
import { TABLE_TOPICS } from "@/content/table-topics";
import { buttonClasses } from "@/components/ui/Button";
import { SIGNAL_TEXT, formatElapsed, randomTopicNumber, signalAt, type Signal } from "@/lib/table-topics/practice";

/**
 * A practice topic and a speaking timer. Without JavaScript the server's topic
 * shows and "Give me a topic" is a plain link to another topic's page; the
 * timer buttons are hidden and a note says how to time yourself. With
 * JavaScript the link picks a new topic in place and starts the timer.
 *
 * The timing card: green at 1:00, amber at 1:30, red at 2:00, always with the
 * words, never colour alone. Screen readers hear each card once (a polite live
 * region); the running time is a timer, which is not announced every second.
 * Green and red are the timing-light colours, not brand colours; amber is the
 * brand's Happy Yellow. White on #1d6b35 and on #a1232b is above 4.5:1.
 */
const CARD: Record<Signal, string> = {
  none: "border-cool-gray bg-white text-ink",
  green: "border-[#1d6b35] bg-[#1d6b35] text-white",
  amber: "border-happy-yellow bg-happy-yellow text-ink",
  red: "border-[#a1232b] bg-[#a1232b] text-white",
};

/** The timer ticks four times a second so the shown second is never late; elapsed time comes from the clock, not the ticks. */
const TICK_MS = 250;

export function TableTopicsPractice({ initialTopic, initialNext }: { initialTopic: number; initialNext: number }) {
  const count = TABLE_TOPICS.length;
  const [topic, setTopic] = useState(initialTopic);
  const [next, setNext] = useState(initialNext);
  // Time banked before the current run, when the current run started (null while stopped), and the latest tick.
  const [bankedMs, setBankedMs] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (startedAt === null) return;
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, [startedAt]);

  const running = startedAt !== null;
  const elapsedMs = bankedMs + (startedAt !== null ? Math.max(0, now - startedAt) : 0);
  const seconds = Math.floor(elapsedMs / 1000);
  const signal = signalAt(seconds);

  function start() {
    const t = Date.now();
    setStartedAt(t);
    setNow(t);
  }
  function pause() {
    if (startedAt === null) return;
    setBankedMs(bankedMs + Math.max(0, Date.now() - startedAt));
    setStartedAt(null);
  }
  function reset() {
    setBankedMs(0);
    setStartedAt(null);
    setNow(0);
  }

  function newTopic(event: MouseEvent<HTMLAnchorElement>) {
    // A new tab or window still follows the link.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const n = randomTopicNumber(count, topic);
    setTopic(n);
    setNext(randomTopicNumber(count, n));
    setBankedMs(0);
    start();
  }

  return (
    <div className="mt-8 grid gap-6 md:grid-cols-2">
      <div className="rounded-card border border-cool-gray bg-white p-5 md:p-6">
        <h3 className="font-heading text-small font-semibold tracking-wide text-true-maroon uppercase">Your topic</h3>
        <div aria-live="polite" className="mt-3 min-h-[5.5rem] md:min-h-[5.25rem]">
          <p key={topic} data-testid="table-topic" className="font-heading text-h3 font-semibold text-loyal-blue motion-safe:animate-fade-in md:text-h2-lg">
            {TABLE_TOPICS[topic - 1]}
          </p>
        </div>
        <a href={`/table-topics/${next}`} onClick={newTopic} className={buttonClasses("primary", "mt-6 w-full sm:w-auto")}>
          Give me a topic
        </a>
      </div>

      <div data-testid="timing-card" data-signal={signal} className={`rounded-card border p-5 md:p-6 ${CARD[signal]}`}>
        <h3 id="timer-title" className="font-heading text-small font-semibold tracking-wide uppercase">
          Timer
        </h3>
        <p role="timer" aria-labelledby="timer-title" className="mt-2 font-heading text-h1-lg font-bold tabular-nums">
          {formatElapsed(seconds)}
        </p>
        <p className="mt-1 font-semibold">{SIGNAL_TEXT[signal]}</p>
        <p data-testid="timing-announcement" aria-live="polite" className="sr-only">
          {signal === "none" ? "" : SIGNAL_TEXT[signal]}
        </p>
        <div className="tt-needs-js mt-6 flex flex-wrap gap-3">
          <button type="button" onClick={running ? pause : start} className={buttonClasses("secondary", "min-w-28")}>
            {running ? "Pause" : "Start"}
          </button>
          <button type="button" onClick={reset} className={buttonClasses("secondary", "min-w-28")}>
            Reset
          </button>
        </div>
        <noscript>
          <style>{".tt-needs-js{display:none}"}</style>
          <p className="mt-6">The timer needs JavaScript. Time yourself with a watch: green card at 1:00, amber at 1:30, red at 2:00.</p>
        </noscript>
      </div>
    </div>
  );
}
