"use client";

import { useActionState } from "react";
import { Notice, cardClass } from "@/components/admin/ui";
import { buttonClasses } from "@/components/ui/Button";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import { formatInIndia } from "@/lib/datetime";
import type { Attendance } from "@/lib/meeting-day/types";

/**
 * Who is in the room: counts, members checked in, members not in yet (the
 * TMOD can mark one present on the meeting day), and guests by first name.
 * On the admin meeting page an admin can also take a member off, on any day,
 * and sees guests' full names.
 */

type Action = (state: AdminActionState, fd: FormData) => Promise<AdminActionState>;
const small = buttonClasses("secondary", "min-h-11 px-4 py-2 text-small");

function PersonButton({ personId, label, name, action }: { personId: string; label: string; name: string; action: Action }) {
  const [state, run, pending] = useActionState(action, IDLE);
  return (
    <form action={run} className="shrink-0">
      <input type="hidden" name="person_id" value={personId} />
      <button type="submit" disabled={pending} className={small}>
        {pending ? "Saving..." : label}
        <span className="sr-only"> for {name}</span>
      </button>
      {state.status === "error" && (
        <p role="alert" className="mt-1 text-small font-semibold text-true-maroon">
          {state.message}
        </p>
      )}
    </form>
  );
}

export function AttendancePanel({ attendance, mode, markPresent, unmarkPresent }: { attendance: Attendance; mode: "host" | "admin"; markPresent: Action; unmarkPresent?: Action }) {
  const { counts, membersIn, membersNotIn, guests } = attendance;
  const canMark = mode === "admin" || attendance.checkInOpen;
  return (
    <section aria-labelledby="attendance-title" className={`${cardClass} space-y-4`} data-testid="attendance">
      <h2 id="attendance-title" className="text-h3 font-semibold text-loyal-blue">
        Attendance
      </h2>
      <p className="font-semibold" data-testid="attendance-counts">
        {counts.members} {counts.members === 1 ? "member" : "members"}, {counts.guests} {counts.guests === 1 ? "guest" : "guests"}
      </p>
      {mode === "host" && !attendance.checkInOpen && <Notice tone="info">Check-in opens on the meeting day.</Notice>}

      <div className="space-y-2">
        <h3 className="font-semibold text-ink">Members in</h3>
        {membersIn.length === 0 ? (
          <p className="text-ink-soft">No one yet.</p>
        ) : (
          <ul className="divide-y divide-cool-gray" data-testid="members-in">
            {membersIn.map((m) => (
              <li key={m.personId} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {m.fullName}{" "}
                  <span className="text-small text-ink-soft">
                    {formatInIndia(m.checkedInAt, "time")}
                    {m.how === "host" ? ", marked by host" : ""}
                  </span>
                </span>
                {mode === "admin" && unmarkPresent && <PersonButton personId={m.personId} name={m.fullName} label="Take off" action={unmarkPresent} />}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="font-semibold text-ink">Members not in</h3>
        {membersNotIn.length === 0 ? (
          <p className="text-ink-soft">Everyone is in.</p>
        ) : (
          <ul className="divide-y divide-cool-gray" data-testid="members-not-in">
            {membersNotIn.map((m) => (
              <li key={m.personId} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2">
                <span>{m.fullName}</span>
                {canMark && <PersonButton personId={m.personId} name={m.fullName} label="Mark present" action={markPresent} />}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="font-semibold text-ink">Guests</h3>
        {guests.length === 0 ? (
          <p className="text-ink-soft">No guests yet.</p>
        ) : (
          <ul className="divide-y divide-cool-gray" data-testid="guests-in">
            {guests.map((g, i) => (
              <li key={`${g.registrationId ?? g.firstName}-${i}`} className="flex min-h-11 items-center justify-between gap-2 py-2">
                <span>{mode === "admin" && g.fullName ? g.fullName : g.firstName}</span>
                <span className="text-small text-ink-soft">{formatInIndia(g.checkedInAt, "time")}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
