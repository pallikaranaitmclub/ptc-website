"use client";

import { useEffect, useState } from "react";
import { startsNavigation } from "@/lib/nav/progress";

/** Fast pages never flash the bar; a stuck navigation never leaves it up for good. */
const SHOW_AFTER_MS = 150;
const GIVE_UP_MS = 10_000;
const FADE_MS = 250;

type Phase = "idle" | "running" | "done";

/**
 * A thin Loyal Blue bar at the very top while a link opens another page, on
 * the public site and in the admin. It starts on the click and ends when the
 * address changes. Fixed position, so nothing on the page moves.
 */
export function NavProgress() {
  const [phase, setPhase] = useState<Phase>("idle");

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    let poll: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      timers.splice(0).forEach(clearTimeout);
      clearInterval(poll);
    };
    const finish = () => {
      stop();
      setPhase((p) => (p === "running" ? "done" : "idle"));
      timers.push(setTimeout(() => setPhase("idle"), FADE_MS));
    };
    const onClick = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(a instanceof HTMLAnchorElement)) return;
      if (!startsNavigation(e, { href: a.href, target: a.target, download: a.hasAttribute("download") }, window.location.href)) return;
      stop();
      const from = window.location.href;
      timers.push(setTimeout(() => setPhase("running"), SHOW_AFTER_MS));
      timers.push(setTimeout(finish, GIVE_UP_MS));
      poll = setInterval(() => {
        if (window.location.href !== from) finish();
      }, 50);
    };
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      stop();
    };
  }, []);

  if (phase === "idle") return null;
  return (
    <div role="progressbar" aria-label="Loading the page" className="pointer-events-none fixed inset-x-0 top-0 z-50 h-1" data-testid="nav-progress">
      <div className={`nav-progress h-full origin-left bg-loyal-blue${phase === "done" ? " nav-progress-done" : ""}`} />
    </div>
  );
}
