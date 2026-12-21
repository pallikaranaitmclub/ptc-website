"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { Notice, linkClass } from "@/components/admin/ui";
import { Honeypot, SelectField, TextField } from "@/components/forms/Fields";
import { GuestConsentCheckbox, GuestOptInCheckbox } from "@/components/forms/GuestConsent";
import { Turnstile, type TurnstileHandle } from "@/components/forms/Turnstile";
import { buttonClasses } from "@/components/ui/Button";
import { formatInIndia } from "@/lib/datetime";
import { ROOM_MESSAGES } from "@/lib/feedback/messages";
import type { PublicRoom } from "@/lib/feedback/types";
import { HEARD_FROM_OPTIONS, HONEYPOT_FIELD } from "@/lib/forms/fields";
import type { CheckInState } from "@/lib/meeting-day/check-in";
import { DAY_MESSAGES } from "@/lib/meeting-day/messages";

/**
 * The Check in tab of /m/<code>. A signed-in member checks in with one tap.
 * A guest fills a short form (name and mobile, email and how they heard
 * optional) with the same consent words as /visit; every guest check-in
 * passes the spam check.
 */

type Action = (state: CheckInState, fd: FormData) => Promise<CheckInState>;
const IDLE: CheckInState = { status: "idle", message: "", fieldErrors: {} };

export function CheckInPanel({
  room,
  isMember,
  checkedInAt,
  siteKey,
  memberAction,
  guestAction,
}: {
  room: PublicRoom;
  isMember: boolean;
  checkedInAt: string | null;
  siteKey: string;
  memberAction: Action;
  guestAction: Action;
}) {
  if (!room.checkInOpen) {
    return (
      <>
        <h2 className="text-h2 font-semibold text-loyal-blue">Check in</h2>
        <p>{DAY_MESSAGES.checkInClosed}</p>
      </>
    );
  }
  return isMember ? <MemberCheckIn checkedInAt={checkedInAt} action={memberAction} /> : <GuestCheckIn siteKey={siteKey} action={guestAction} />;
}

function MemberCheckIn({ checkedInAt, action }: { checkedInAt: string | null; action: Action }) {
  const [state, dispatch, pending] = useActionState(action, IDLE);
  const at = state.checkedInAt ?? checkedInAt;
  return (
    <>
      <h2 className="text-h2 font-semibold text-loyal-blue">Check in</h2>
      {at ? (
        <p className="text-h3 font-semibold text-ink" role="status" data-testid="checked-in">
          Checked in at {formatInIndia(at, "time")}
        </p>
      ) : (
        <form
          aria-label="Check in"
          onSubmit={(event) => {
            event.preventDefault();
            if (pending) return;
            const fd = new FormData(event.currentTarget);
            startTransition(() => dispatch(fd));
          }}
          className="space-y-4"
        >
          <p>Tap once to tell the club you are here.</p>
          {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
          <button type="submit" aria-disabled={pending || undefined} className={buttonClasses("primary", "w-full aria-disabled:cursor-wait")}>
            {pending ? "Checking in..." : "I'm here"}
          </button>
        </form>
      )}
    </>
  );
}

function GuestCheckIn({ siteKey, action }: { siteKey: string; action: Action }) {
  const [state, dispatch, pending] = useActionState(action, IDLE);
  const formRef = useRef<HTMLFormElement>(null);
  const turnstile = useRef<TurnstileHandle>(null);
  const [notReady, setNotReady] = useState(false);

  useEffect(() => {
    if (state.status === "error") turnstile.current?.reset();
  }, [state]);

  if (state.status === "ok") {
    return (
      <>
        <h2 className="text-h2 font-semibold text-loyal-blue">Check in</h2>
        <Notice tone="ok">{state.message}</Notice>
      </>
    );
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const ok = Boolean(turnstile.current?.hasToken());
    setNotReady(!ok);
    if (!ok) return;
    const fd = new FormData(event.currentTarget);
    startTransition(() => dispatch(fd));
  }
  const err = state.status === "error" ? state.fieldErrors : {};
  return (
    <>
      <h2 className="text-h2 font-semibold text-loyal-blue">Check in</h2>
      <p>
        Welcome! Please tell us who you are. Members can{" "}
        <Link href="/members/login" className={linkClass}>
          sign in
        </Link>{" "}
        to check in with one tap.
      </p>
      <form ref={formRef} aria-label="Guest check-in" noValidate onSubmit={onSubmit} className="relative space-y-5">
        <Honeypot name={HONEYPOT_FIELD} />
        {notReady && <Notice tone="error">{ROOM_MESSAGES.turnstileNotReady}</Notice>}
        {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
        <TextField id="checkin-name" name="full_name" label="Full name" autoComplete="name" error={err.full_name} />
        <TextField id="checkin-phone" name="phone" label="Mobile number" type="tel" inputMode="tel" autoComplete="tel" hint="An Indian mobile number." error={err.phone} />
        <TextField id="checkin-email" name="email" label="Email" type="email" inputMode="email" autoComplete="email" optional error={err.email} />
        <SelectField id="checkin-heard" name="heard_from" label="How did you hear about us?" options={HEARD_FROM_OPTIONS} optional error={err.heard_from} />
        <GuestConsentCheckbox id="checkin-consent" error={err.consent} />
        <GuestOptInCheckbox id="checkin-optin" />
        <Turnstile ref={turnstile} siteKey={siteKey} action="room" formRef={formRef} />
        <button type="submit" aria-disabled={pending || undefined} className={buttonClasses("primary", "w-full sm:w-auto aria-disabled:cursor-wait")}>
          {pending ? "Checking in..." : "Check in"}
        </button>
      </form>
    </>
  );
}
