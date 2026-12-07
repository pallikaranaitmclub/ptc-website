"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { phaseAt, type CelebrationPhase } from "@/lib/celebration/state";
import { subscribeMinute } from "./clock";

type Props = {
  /** ISO UTC instants of the meeting. */
  startsAt: string;
  endsAt: string;
  /** What the server worked out when it rendered (the page is cached for up to a minute or more). */
  serverPhase: CelebrationPhase;
  before: ReactNode;
  during: ReactNode;
  after: ReactNode;
};

/**
 * Shows the part of the page that fits the time now. The server renders all
 * three parts; the browser picks one with its own clock and checks again each
 * minute, so a cached page switches at the start and the end without a reload.
 */
export function PhaseSwitch({ startsAt, endsAt, serverPhase, before, during, after }: Props) {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  const phase = useSyncExternalStore(
    subscribeMinute,
    () => phaseAt(Date.now(), start, end),
    () => serverPhase,
  );
  return <>{phase === "before" ? before : phase === "during" ? during : after}</>;
}
