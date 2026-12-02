"use client";

import { msToNextMinute } from "@/lib/celebration/state";

/**
 * Small external stores for useSyncExternalStore: one that wakes at every
 * whole clock minute (and when the tab becomes visible again), one for the
 * reduced-motion setting.
 */

export function subscribeMinute(onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => {
    timer = setTimeout(() => {
      onChange();
      schedule();
    }, msToNextMinute(Date.now()) + 50);
  };
  schedule();
  const onVisible = () => {
    if (document.visibilityState === "visible") onChange();
  };
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

const REDUCED = "(prefers-reduced-motion: reduce)";

export function subscribeReducedMotion(onChange: () => void): () => void {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia(REDUCED).matches;
}
