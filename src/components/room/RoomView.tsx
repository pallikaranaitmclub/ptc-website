"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Notice, linkClass } from "@/components/admin/ui";
import { describedBy, FieldError, Honeypot, inputBase, inputBorder } from "@/components/forms/Fields";
import { Turnstile, type TurnstileHandle } from "@/components/forms/Turnstile";
import { buttonClasses } from "@/components/ui/Button";
import { HONEYPOT_FIELD } from "@/lib/forms/fields";
import { ROOM_MESSAGES } from "@/lib/feedback/messages";
import { startRoomPoll } from "@/lib/feedback/poll";
import type { RateState, SlipState, VoteState } from "@/lib/feedback/room-pipeline";
import { CATEGORY_LABELS, FEEDBACK_LIMITS, VOTE_CATEGORIES, type MyVote, type PublicRoom } from "@/lib/feedback/types";
import type { CheckInState } from "@/lib/meeting-day/check-in";
import { CheckInPanel } from "./CheckInPanel";

/**
 * The phone page behind the meeting's QR code: four tabs (Check in, Vote,
 * Feedback slips, Rate the meeting). Check in comes first; the page opens on
 * Vote once voting has opened. A guest's first write in the room passes the
 * Turnstile check; after that the server knows them by the ballot cookie, so
 * later taps go straight through.
 */

export type RoomTab = "checkin" | "vote" | "slips" | "rate";
type Action<S> = (state: S, fd: FormData) => Promise<S>;

type Props = {
  room: PublicRoom;
  myVotes: MyVote[];
  isMember: boolean;
  /** A guest who already has this room's ballot cookie (passed Turnstile). */
  hasBallot: boolean;
  siteKey: string;
  initialTab: RoomTab;
  voteAction: Action<VoteState>;
  slipAction: Action<SlipState>;
  rateAction: Action<RateState>;
  /** A signed-in member's check-in time today, or null. */
  checkedInAt: string | null;
  memberCheckInAction: Action<CheckInState>;
  guestCheckInAction: Action<CheckInState>;
};

const TABS: { id: RoomTab; label: string }[] = [
  { id: "checkin", label: "Check in" },
  { id: "vote", label: "Vote" },
  { id: "slips", label: "Feedback slips" },
  { id: "rate", label: "Rate the meeting" },
];

const IDLE = { status: "idle" as const, message: "", fieldErrors: {} };

export function RoomView(props: Props) {
  const { room, isMember } = props;
  const [tab, setTab] = useState<RoomTab>(props.initialTab);
  const [verified, setVerified] = useState(isMember || props.hasBallot);
  const base = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const router = useRouter();

  // While voting has not opened, look again every 10 seconds so the names appear when the TMOD opens it:
  // paused while the tab is hidden, and stopped once voting can no longer open (4 hours after the start) or the room's window ends.
  const { votingStatus, windowOpen, startsAt, windowEndsOn } = room;
  useEffect(
    () =>
      startRoomPoll({ votingStatus, windowOpen, startsAt, windowEndsOn }, {
        refresh: () => router.refresh(),
        now: () => new Date(),
        isVisible: () => document.visibilityState === "visible",
        onVisibilityChange: (cb) => {
          document.addEventListener("visibilitychange", cb);
          return () => document.removeEventListener("visibilitychange", cb);
        },
      }),
    [votingStatus, windowOpen, startsAt, windowEndsOn, router],
  );

  function onKey(event: KeyboardEvent<HTMLButtonElement>, i: number) {
    const next = event.key === "ArrowRight" ? i + 1 : event.key === "ArrowLeft" ? i - 1 : event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const j = (next + TABS.length) % TABS.length;
    setTab(TABS[j].id);
    tabRefs.current[j]?.focus();
  }

  const shared = { verified, onVerified: () => setVerified(true), siteKey: props.siteKey, isMember };

  return (
    <div className="space-y-6">
      <div role="tablist" aria-label="Meeting feedback" className="grid grid-cols-2 gap-1 rounded-button sm:grid-cols-4 border border-cool-gray bg-fair-gray p-1">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            id={`${base}-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`${base}-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => onKey(e, i)}
            className={`min-h-12 rounded-button px-2 py-2 text-center font-heading text-small font-semibold leading-tight ${tab === t.id ? "bg-loyal-blue text-white" : "bg-white text-loyal-blue"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {TABS.map((t) => (
        <section key={t.id} id={`${base}-panel-${t.id}`} role="tabpanel" aria-labelledby={`${base}-tab-${t.id}`} hidden={tab !== t.id} tabIndex={0} className="space-y-4 focus:outline-none">
          {t.id === "checkin" && (
            <CheckInPanel
              room={room}
              isMember={isMember}
              checkedInAt={props.checkedInAt}
              siteKey={props.siteKey}
              memberAction={props.memberCheckInAction}
              guestAction={props.guestCheckInAction}
            />
          )}
          {t.id === "vote" && <VotePanel {...shared} room={room} myVotes={props.myVotes} action={props.voteAction} />}
          {t.id === "slips" && <SlipPanel {...shared} room={room} action={props.slipAction} />}
          {t.id === "rate" && <RatePanel {...shared} room={room} action={props.rateAction} />}
        </section>
      ))}
    </div>
  );
}

type Shared = { verified: boolean; onVerified: () => void; siteKey: string; isMember: boolean };

/**
 * Turnstile only for a guest who has not passed it in this room yet: the
 * widget's handle, whether to say it is still loading, and a check that is
 * false (and shows that message) while it has no token.
 */
function useGuestCheck(verified: boolean) {
  const turnstile = useRef<TurnstileHandle>(null);
  const [notReady, setNotReady] = useState(false);
  const ready = (): boolean => {
    const ok = verified || Boolean(turnstile.current?.hasToken());
    setNotReady(!ok);
    return ok;
  };
  return [turnstile, notReady, ready] as const;
}

function PanelHeading({ children }: { children: ReactNode }) {
  return <h2 className="text-h2 font-semibold text-loyal-blue">{children}</h2>;
}

function Status({ state }: { state: { status: string; message: string } }) {
  if (state.status === "idle" || !state.message) return null;
  return <Notice tone={state.status === "ok" ? "ok" : "error"}>{state.message}</Notice>;
}

// Vote ---------------------------------------------------------------------------------

function VotePanel({ room, myVotes, action, verified, onVerified, siteKey, isMember }: Shared & { room: PublicRoom; myVotes: MyVote[]; action: Action<VoteState> }) {
  const [state, dispatch, pending] = useActionState(action, { ...IDLE, myVotes });
  const formRef = useRef<HTMLFormElement>(null);
  const [turnstile, notReady, ready] = useGuestCheck(verified);
  const votes = state.status === "idle" ? myVotes : state.myVotes.length > 0 || state.status === "ok" ? state.myVotes : myVotes;

  useEffect(() => {
    if (state.verified) onVerified();
    if (state.status === "error" && !state.verified) turnstile.current?.reset();
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  if (room.votingStatus === "not_open") {
    return (
      <>
        <PanelHeading>{ROOM_MESSAGES.votingSoon}</PanelHeading>
        <p>The Toastmaster of the Day opens voting near the end of the meeting. This page shows the names as soon as it opens.</p>
      </>
    );
  }
  if (room.votingStatus === "closed") {
    return (
      <>
        <PanelHeading>{ROOM_MESSAGES.votingClosed}</PanelHeading>
        <p>Thank you for voting. The winners are announced at the meeting.</p>
      </>
    );
  }
  if ((room.membersOnly && !isMember) || state.signIn) {
    return (
      <>
        <PanelHeading>Vote</PanelHeading>
        <Notice tone="info">
          {ROOM_MESSAGES.membersOnly}{" "}
          <Link href="/members/login" className={linkClass}>
            Sign in
          </Link>
        </Notice>
      </>
    );
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (!ready()) return;
    const fd = new FormData(event.currentTarget, submitter);
    startTransition(() => dispatch(fd));
  }

  const chosen = (category: string) => votes.find((v) => v.category === category)?.candidateId ?? null;
  return (
    <>
      <PanelHeading>Vote</PanelHeading>
      <p>Choose one name in each category. You can change your vote until voting closes.</p>
      <form ref={formRef} aria-label="Vote" noValidate onSubmit={onSubmit} className="relative space-y-6" aria-busy={pending}>
        <Honeypot name={HONEYPOT_FIELD} />
        {notReady && <Notice tone="error">{ROOM_MESSAGES.turnstileNotReady}</Notice>}
        <Status state={state} />
        {VOTE_CATEGORIES.map((category) => {
          const options = room.candidates.filter((c) => c.category === category);
          if (options.length === 0) return null;
          const current = chosen(category);
          return (
            <fieldset key={category} className="space-y-2" data-testid={`vote-${category}`}>
              <legend className="text-h3 font-semibold text-ink">{CATEGORY_LABELS[category]}</legend>
              <ul className="grid gap-2">
                {options.map((c) => {
                  const mine = current === c.candidateId;
                  return (
                    <li key={c.candidateId}>
                      <button
                        type="submit"
                        name="choice"
                        value={`${category}:${c.candidateId}`}
                        aria-pressed={mine}
                        disabled={pending}
                        className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-button border px-4 py-2 text-left font-semibold active:translate-y-px disabled:opacity-60 ${mine ? "border-2 border-loyal-blue bg-loyal-blue text-white" : "border-ink-soft bg-white text-ink hover:border-loyal-blue"}`}
                      >
                        <span>{c.name}</span>
                        {mine && <span className="text-small">Your vote</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          );
        })}
        {!verified && <Turnstile ref={turnstile} siteKey={siteKey} action="room" formRef={formRef} />}
      </form>
    </>
  );
}

// Feedback slips -----------------------------------------------------------------------

function TextBox({ id, name, label, hint, max, error, rows = 4 }: { id: string; name: string; label: string; hint?: string; max: number; error?: string; rows?: number }) {
  const hintId = `${id}-hint`;
  return (
    <div>
      <label htmlFor={id} className="block font-semibold text-ink">
        {label}
      </label>
      <p id={hintId} className="mt-1 text-small text-ink-soft">
        {hint ? `${hint} ` : ""}Up to {max} characters.
      </p>
      <textarea
        id={id}
        name={name}
        rows={rows}
        maxLength={max}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(hintId, error && `${id}-error`)}
        className={`mt-2 ${inputBase} ${inputBorder} py-3 leading-normal`}
      />
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}

function NameBox({ id, label, error }: { id: string; label: string; error?: string }) {
  return (
    <div>
      <label htmlFor={id} className="block font-semibold text-ink">
        {label}
      </label>
      <input
        id={id}
        name={id.endsWith("writer") ? "writer_name" : "name"}
        type="text"
        maxLength={FEEDBACK_LIMITS.name}
        autoComplete="name"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`mt-2 ${inputBase} ${inputBorder}`}
      />
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}

function SlipPanel({ room, action, verified, onVerified, siteKey }: Shared & { room: PublicRoom; action: Action<SlipState> }) {
  const [state, dispatch, pending] = useActionState(action, IDLE);
  const formRef = useRef<HTMLFormElement>(null);
  const [turnstile, notReady, ready] = useGuestCheck(verified);
  const id = useId();

  useEffect(() => {
    if (state.verified) onVerified();
    if (state.status === "ok") formRef.current?.reset();
    if (state.status === "error" && !state.verified) turnstile.current?.reset();
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!room.windowOpen) {
    return (
      <>
        <PanelHeading>Feedback slips</PanelHeading>
        <p>{ROOM_MESSAGES.feedbackSoon}</p>
      </>
    );
  }
  if (room.slipTargets.length === 0) {
    return (
      <>
        <PanelHeading>Feedback slips</PanelHeading>
        <p>{ROOM_MESSAGES.noSpeakers}</p>
      </>
    );
  }
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !ready()) return;
    const fd = new FormData(event.currentTarget);
    startTransition(() => dispatch(fd));
  }
  const err = state.status === "error" ? state.fieldErrors : {};
  return (
    <>
      <PanelHeading>Feedback slips</PanelHeading>
      <p>Write a short note to a speaker. Only the speaker reads it.</p>
      <form ref={formRef} aria-label="Feedback slip" noValidate onSubmit={onSubmit} className="relative space-y-5">
        <Honeypot name={HONEYPOT_FIELD} />
        {notReady && <Notice tone="error">{ROOM_MESSAGES.turnstileNotReady}</Notice>}
        <Status state={state} />
        <div>
          <label htmlFor={`${id}-speaker`} className="block font-semibold text-ink">
            Speaker
          </label>
          <select
            id={`${id}-speaker`}
            name="target_id"
            defaultValue=""
            aria-invalid={err.target_id ? true : undefined}
            aria-describedby={err.target_id ? `${id}-speaker-error` : undefined}
            className={`mt-2 ${inputBase} ${inputBorder} appearance-auto`}
          >
            <option value="">Choose a speaker</option>
            {room.slipTargets.map((s) => (
              <option key={s.targetId} value={s.targetId}>
                {s.fullName}
              </option>
            ))}
          </select>
          <FieldError id={`${id}-speaker-error`}>{err.target_id}</FieldError>
        </div>
        <TextBox id={`${id}-well`} name="went_well" label="What worked well" max={FEEDBACK_LIMITS.slipText} error={err.went_well} hint="Write in this box, the next one, or both." />
        <TextBox id={`${id}-next`} name="try_next" label="One thing to try next time" max={FEEDBACK_LIMITS.slipText} error={err.try_next} />
        <NameBox id={`${id}-writer`} label="Your name (optional, leave blank to stay anonymous)" error={err.writer_name} />
        {!verified && <Turnstile ref={turnstile} siteKey={siteKey} action="room" formRef={formRef} />}
        <button type="submit" aria-disabled={pending || undefined} className={buttonClasses("primary", "w-full sm:w-auto aria-disabled:cursor-wait")}>
          {pending ? "Sending..." : "Send slip"}
        </button>
      </form>
    </>
  );
}

// Rate the meeting ---------------------------------------------------------------------

const STAR_PATH = "M10 1.8l2.5 5.3 5.8.7-4.3 4 1.1 5.7L10 14.7l-5.1 2.8 1.1-5.7-4.3-4 5.8-.7z";

function Star({ filled }: { filled: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" width="28" height="28" className={filled ? "text-loyal-blue" : "text-ink-soft"}>
      <path d={STAR_PATH} fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

function RatePanel({ room, action, verified, onVerified, siteKey, isMember }: Shared & { room: PublicRoom; action: Action<RateState> }) {
  const [state, dispatch, pending] = useActionState(action, IDLE);
  const formRef = useRef<HTMLFormElement>(null);
  const [turnstile, notReady, ready] = useGuestCheck(verified);
  const [stars, setStars] = useState(0);
  const id = useId();

  useEffect(() => {
    if (state.verified) onVerified();
    if (state.status === "error" && !state.verified) turnstile.current?.reset();
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!room.windowOpen) {
    return (
      <>
        <PanelHeading>Rate the meeting</PanelHeading>
        <p>{ROOM_MESSAGES.feedbackSoon}</p>
      </>
    );
  }
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !ready()) return;
    const fd = new FormData(event.currentTarget);
    startTransition(() => dispatch(fd));
  }
  const err = state.status === "error" ? state.fieldErrors : {};
  return (
    <>
      <PanelHeading>Rate the meeting</PanelHeading>
      <p>Tell the club how Meeting #{room.meetingNumber} went. You can send it again to change it.</p>
      <form ref={formRef} aria-label="Rate the meeting" noValidate onSubmit={onSubmit} className="relative space-y-5">
        <Honeypot name={HONEYPOT_FIELD} />
        {notReady && <Notice tone="error">{ROOM_MESSAGES.turnstileNotReady}</Notice>}
        <Status state={state} />
        <fieldset aria-describedby={err.stars ? `${id}-stars-error` : undefined}>
          <legend className="font-semibold text-ink">How was the meeting?</legend>
          <div className="mt-2 flex flex-wrap gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className="inline-flex size-12 cursor-pointer items-center justify-center rounded-button has-focus-visible:outline-3 has-focus-visible:outline-happy-yellow has-focus-visible:ring-2 has-focus-visible:ring-loyal-blue">
                <input type="radio" name="stars" value={n} className="sr-only" onChange={() => setStars(n)} />
                <Star filled={n <= stars} />
                <span className="sr-only">
                  {n} {n === 1 ? "star" : "stars"}
                </span>
              </label>
            ))}
          </div>
          <p className="text-small text-ink-soft" aria-live="polite">
            {stars > 0 ? `${stars} out of 5` : "Choose 1 to 5 stars."}
          </p>
          <FieldError id={`${id}-stars-error`}>{err.stars}</FieldError>
        </fieldset>
        <TextBox id={`${id}-enjoyed`} name="enjoyed" label="What did you enjoy?" max={FEEDBACK_LIMITS.ratingText} error={err.enjoyed} rows={3} />
        <TextBox id={`${id}-improve`} name="improve" label="What should we improve?" max={FEEDBACK_LIMITS.ratingText} error={err.improve} rows={3} />
        {!isMember && (
          <fieldset aria-describedby={err.come_again ? `${id}-come-error` : undefined}>
            <legend className="font-semibold text-ink">Would you come again?</legend>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(["yes", "maybe", "no"] as const).map((v) => (
                <label key={v} className="flex min-h-12 cursor-pointer items-center gap-2 rounded-button border border-ink-soft bg-white px-3 has-checked:border-2 has-checked:border-loyal-blue has-checked:bg-fair-gray">
                  <input type="radio" name="come_again" value={v} className="size-5 shrink-0 accent-loyal-blue" />
                  <span>{v === "yes" ? "Yes" : v === "maybe" ? "Maybe" : "No"}</span>
                </label>
              ))}
            </div>
            <FieldError id={`${id}-come-error`}>{err.come_again}</FieldError>
          </fieldset>
        )}
        <NameBox id={`${id}-name`} label="Your name (optional, leave blank to stay anonymous)" error={err.name} />
        {!verified && <Turnstile ref={turnstile} siteKey={siteKey} action="room" formRef={formRef} />}
        <button type="submit" aria-disabled={pending || undefined} className={buttonClasses("primary", "w-full sm:w-auto aria-disabled:cursor-wait")}>
          {pending ? "Sending..." : "Send rating"}
        </button>
      </form>
    </>
  );
}
