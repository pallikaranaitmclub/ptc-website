"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { Notice, cardClass } from "@/components/admin/ui";
import { FieldError, inputBase, inputBorder } from "@/components/forms/Fields";
import { buttonClasses } from "@/components/ui/Button";
import { IDLE, type AdminActionState } from "@/lib/admin/action-state";
import { hostVotingView } from "@/lib/feedback/host-view";
import { tallies } from "@/lib/feedback/results";
import { CATEGORY_LABELS, FEEDBACK_LIMITS, VOTE_CATEGORIES, type HostRoom, type VoteCategory, type VoteResult, type VotingStatus } from "@/lib/feedback/types";

type Action = (state: AdminActionState, fd: FormData) => Promise<AdminActionState>;
type Results = { ok: true; votingStatus: VotingStatus; results: VoteResult[] } | { ok: false; message: string };

export type HostActions = {
  fill: Action;
  add: Action;
  rename: Action;
  remove: Action;
  setVoting: Action;
  saveWinner: Action;
  results: () => Promise<Results>;
};

const small = buttonClasses("secondary", "min-h-11 px-4 py-2 text-small");
const POLL_MS = 5_000;

function Result({ state }: { state: AdminActionState }) {
  if (state.status === "idle") return null;
  return <Notice tone={state.status === "ok" ? "ok" : "error"}>{state.message}</Notice>;
}

/** One name: rename in place or remove (only before voting opens). */
function CandidateRow({ id, name, actions }: { id: string; name: string; actions: HostActions }) {
  const [renameState, rename, renaming] = useActionState(actions.rename, IDLE);
  const [removeState, remove, removing] = useActionState(actions.remove, IDLE);
  const [editing, setEditing] = useState(false);
  // A saved name closes the edit box (set while rendering, on a new answer only).
  const [seen, setSeen] = useState(renameState);
  if (seen !== renameState) {
    setSeen(renameState);
    if (renameState.status === "ok") setEditing(false);
  }
  return (
    <li className="space-y-2 py-3" data-testid="host-candidate">
      {editing ? (
        <form action={rename} className="space-y-2">
          <input type="hidden" name="candidate_id" value={id} />
          <label htmlFor={`rename-${id}`} className="block font-semibold">
            New name for {name}
          </label>
          <input id={`rename-${id}`} name="name" defaultValue={name} maxLength={FEEDBACK_LIMITS.name} className={`${inputBase} ${inputBorder}`} />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={renaming} className={small}>
              {renaming ? "Saving..." : "Save name"}
            </button>
            <button type="button" onClick={() => setEditing(false)} className={small}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">{name}</span>
          <span className="flex gap-2">
            <button type="button" onClick={() => setEditing(true)} className={small}>
              Rename<span className="sr-only"> {name}</span>
            </button>
            <form action={remove}>
              <input type="hidden" name="candidate_id" value={id} />
              <button type="submit" disabled={removing} className={buttonClasses("secondary", "min-h-11 border-true-maroon px-4 py-2 text-small text-true-maroon")}>
                Remove<span className="sr-only"> {name}</span>
              </button>
            </form>
          </span>
        </div>
      )}
      <Result state={renameState.status === "error" ? renameState : removeState.status === "error" ? removeState : IDLE} />
    </li>
  );
}

function AddName({ category, actions }: { category: VoteCategory; actions: HostActions }) {
  const [state, add, pending] = useActionState(actions.add, IDLE);
  // A new key empties the form after a name is added (set while rendering, on a new answer only).
  const [key, setKey] = useState(0);
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state.status === "ok") setKey((k) => k + 1);
  }
  const id = `add-${category}`;
  return (
    <form key={key} action={add} className="space-y-2">
      <input type="hidden" name="category" value={category} />
      <label htmlFor={id} className="block font-semibold">
        Add a name to {CATEGORY_LABELS[category]}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          name="name"
          maxLength={FEEDBACK_LIMITS.name}
          aria-invalid={state.fieldErrors.name ? true : undefined}
          aria-describedby={state.fieldErrors.name ? `${id}-error` : undefined}
          className={`${inputBase} ${inputBorder}`}
        />
        <button type="submit" disabled={pending} className={buttonClasses("secondary", "shrink-0 px-4")}>
          Add
        </button>
      </div>
      <FieldError id={`${id}-error`}>{state.fieldErrors.name}</FieldError>
      {state.status === "error" && !state.fieldErrors.name && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}

function SaveWinner({ category, rows, leaderId, saved, actions }: { category: VoteCategory; rows: VoteResult[]; leaderId: string | null; saved: string | null; actions: HostActions }) {
  const [state, save, pending] = useActionState(actions.saveWinner, IDLE);
  const id = `winner-${category}`;
  const savedId = rows.find((r) => r.name === saved)?.candidateId;
  return (
    <form action={save} className="space-y-2 border-t border-cool-gray pt-3">
      <input type="hidden" name="category" value={category} />
      <label htmlFor={id} className="block font-semibold">
        Winner of {CATEGORY_LABELS[category]}
      </label>
      <select id={id} name="candidate_id" defaultValue={savedId ?? leaderId ?? ""} className={`${inputBase} ${inputBorder} appearance-auto`}>
        <option value="">No winner</option>
        {rows.map((r) => (
          <option key={r.candidateId} value={r.candidateId}>
            {r.name} ({r.votes})
          </option>
        ))}
      </select>
      <button type="submit" disabled={pending} className={buttonClasses("primary", "w-full sm:w-auto")}>
        {pending ? "Saving..." : "Save winner"}
        <span className="sr-only"> for {CATEGORY_LABELS[category]}</span>
      </button>
      {saved && <p className="text-small">Saved: {saved}</p>}
      <Result state={state} />
    </form>
  );
}

/**
 * The host's controls: names per category (fill from the booked roles, add,
 * rename, remove: only before voting opens), open and close voting, the live
 * counts (read every 5 seconds while voting is open and this tab is in view),
 * and after the close, the winner of each category.
 */
export function HostPanel({ room, initialResults, actions }: { room: HostRoom; initialResults: VoteResult[]; actions: HostActions }) {
  const router = useRouter();
  const [fillState, fill, filling] = useActionState(actions.fill, IDLE);
  const [votingState, setVoting, switching] = useActionState(actions.setVoting, IDLE);
  const [live, setLive] = useState<{ status: VotingStatus; results: VoteResult[]; error: string | null }>({ status: room.votingStatus, results: initialResults, error: null });
  const [lastRoom, setLastRoom] = useState(room);
  if (lastRoom !== room) {
    setLastRoom(room);
    setLive({ status: room.votingStatus, results: initialResults, error: null });
  }
  const status = live.status;

  useEffect(() => {
    if (status !== "open") return;
    let stopped = false;
    async function tick() {
      if (stopped || document.visibilityState !== "visible") return;
      const r = await actions.results().catch(() => null);
      if (stopped || !r) return;
      if (!r.ok) {
        setLive((l) => ({ ...l, error: r.message }));
        return;
      }
      setLive({ status: r.votingStatus, results: r.results, error: null });
      if (r.votingStatus !== "open") router.refresh();
    }
    const timer = window.setInterval(tick, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [status, actions, router]);

  const groups = tallies(live.results);
  const winners = new Map(room.winners.map((w) => [w.category, w.candidateName]));
  const editable = status === "not_open";
  // One primary action at a time: Open voting, then Close voting, then Save winner. Never open again.
  const view = hostVotingView(status, room);

  return (
    <div className="space-y-8">
      <section aria-labelledby="voting-title" className={`${cardClass} space-y-4`}>
        <h2 id="voting-title" className="text-h3 font-semibold text-loyal-blue">
          Voting: <span data-testid="voting-status">{status === "open" ? "open" : status === "closed" ? "closed" : "not open yet"}</span>
        </h2>
        {view.note ? (
          <p className="font-semibold" data-testid="auto-closed">
            {view.note}
          </p>
        ) : (
          <p className="text-small text-ink-soft">
            {status === "closed" ? "Voting has closed. Choose the winners below." : "Voting closes by itself 4 hours after the meeting starts. Once closed it cannot open again. Names can change only before you open it."}
          </p>
        )}
        {view.button && (
          <form action={setVoting} className="flex flex-wrap gap-2">
            {view.button === "open" ? (
              <button type="submit" name="status" value="open" disabled={switching} className={buttonClasses("primary", "w-full sm:w-auto")}>
                Open voting
              </button>
            ) : (
              <button type="submit" name="status" value="closed" disabled={switching} className={buttonClasses("primary", "w-full sm:w-auto")}>
                Close voting
              </button>
            )}
          </form>
        )}
        <Result state={votingState} />
      </section>

      {editable && (
        <section aria-labelledby="names-title" className={`${cardClass} space-y-4`}>
          <h2 id="names-title" className="text-h3 font-semibold text-loyal-blue">
            Names on the ballot
          </h2>
          <form action={fill}>
            <button type="submit" disabled={filling} className={buttonClasses("secondary", "w-full sm:w-auto")}>
              {filling ? "Filling..." : "Fill from roles"}
            </button>
          </form>
          <Result state={fillState} />
          {VOTE_CATEGORIES.map((category) => {
            const names = room.candidates.filter((c) => c.category === category);
            return (
              <div key={category} className="space-y-2 border-t border-cool-gray pt-4">
                <h3 className="font-heading font-semibold text-ink">{CATEGORY_LABELS[category]}</h3>
                {names.length === 0 ? (
                  <p className="text-small text-ink-soft">No names yet. Fill from roles or add one below.</p>
                ) : (
                  <ul className="divide-y divide-cool-gray">
                    {names.map((c) => (
                      <CandidateRow key={c.candidateId} id={c.candidateId} name={c.name} actions={actions} />
                    ))}
                  </ul>
                )}
                <AddName category={category} actions={actions} />
              </div>
            );
          })}
        </section>
      )}

      {!editable && (
        <section aria-labelledby="results-title" className={`${cardClass} space-y-4`} data-testid="host-results">
          <h2 id="results-title" className="text-h3 font-semibold text-loyal-blue">
            {status === "open" ? "Live results" : "Results"}
          </h2>
          {status === "open" && <p className="text-small text-ink-soft">Updates every 5 seconds while this page is open.</p>}
          {live.error && <Notice tone="error">{live.error}</Notice>}
          {groups.map((g) => (
            <div key={g.category} className="space-y-2 border-t border-cool-gray pt-3" data-testid={`results-${g.category}`}>
              <h3 className="font-heading font-semibold text-ink">
                {CATEGORY_LABELS[g.category]} <span className="font-body text-small font-normal text-ink-soft">({g.total} {g.total === 1 ? "vote" : "votes"})</span>
              </h3>
              {g.tie && (
                <p className="font-semibold text-true-maroon" data-testid="tie">
                  Tie at the top. Choose the winner by hand.
                </p>
              )}
              <ul className="space-y-1">
                {g.rows.map((r) => (
                  <li key={r.candidateId} className="flex justify-between gap-3">
                    <span className={r.leading ? "font-semibold" : ""}>
                      {r.name}
                      {r.notInTime && (
                        <span className="ml-2 inline-block rounded-button border border-true-maroon px-2 text-small font-semibold text-true-maroon" data-testid="not-in-time">
                          Not in time
                        </span>
                      )}
                    </span>
                    <span data-testid="votes">
                      {r.votes} {r.votes === 1 ? "vote" : "votes"}
                    </span>
                  </li>
                ))}
              </ul>
              {status === "closed" && <SaveWinner category={g.category} rows={g.rows} leaderId={g.leaderId} saved={winners.get(g.category) ?? null} actions={actions} />}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
