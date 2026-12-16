import { agendaTimeText, type AgendaItem, type Speech } from "@/lib/roles/agenda";

const level = (s: Speech) => [s.path, s.level ? `Level ${s.level}` : null].filter(Boolean).join(", ");

/** One speech: the speaker, the speech details and the evaluator. */
function SpeechCard({ speech }: { speech: Speech }) {
  return (
    <li className="rounded-card border border-cool-gray bg-white p-4 break-inside-avoid" data-testid="agenda-speech">
      <p className="font-semibold break-words">
        {speech.speaker} <span className="font-normal text-ink-soft">({speech.speakerRole})</span>
      </p>
      {speech.title && <p className="mt-1 font-heading font-semibold break-words text-loyal-blue">{speech.title}</p>}
      <dl className="mt-2 grid gap-x-4 gap-y-1 text-small sm:grid-cols-2">
        {level(speech) && (
          <div>
            <dt className="inline font-semibold">Path: </dt>
            <dd className="inline break-words">{level(speech)}</dd>
          </div>
        )}
        {speech.project && (
          <div>
            <dt className="inline font-semibold">Project: </dt>
            <dd className="inline break-words">{speech.project}</dd>
          </div>
        )}
        {speech.minutesText && (
          <div>
            <dt className="inline font-semibold">Time: </dt>
            <dd className="inline">{speech.minutesText}</dd>
          </div>
        )}
        <div>
          <dt className="inline font-semibold">Evaluator: </dt>
          <dd className="inline break-words">{speech.evaluator}</dd>
        </div>
      </dl>
    </li>
  );
}

/**
 * The agenda as an ordered list: India time range, segment, what happens,
 * who does it, and the speeches with their evaluators. Prints cleanly
 * (segments never split across pages).
 */
export function AgendaList({ items }: { items: readonly AgendaItem[] }) {
  return (
    <ol className="divide-y divide-cool-gray rounded-card border border-cool-gray bg-white print:border-0" data-testid="agenda">
      {items.map((item, i) => (
        <li key={`${item.key}-${i}`} className="grid gap-1 p-4 break-inside-avoid sm:grid-cols-[10rem_1fr] sm:gap-6 md:px-6" data-testid="agenda-item" data-key={item.key}>
          <p className="font-heading text-small font-semibold text-true-maroon">
            <time dateTime={item.startsAt}>{agendaTimeText(item)}</time>
            <span className="block font-body font-normal text-ink-soft">{item.minutes} min</span>
          </p>
          <div className="min-w-0">
            <h3 className="font-heading text-h3 font-semibold text-loyal-blue md:text-h3-lg">{item.title}</h3>
            {item.description && <p className="mt-1 text-ink-soft">{item.description}</p>}
            {item.people.length > 0 && (
              <ul className="mt-2 space-y-1" aria-label={`Who: ${item.title}`}>
                {item.people.map((p, j) => (
                  <li key={j} className="break-words">
                    {p.role ? (
                      <>
                        <span className="font-semibold">{p.role}:</span> <span className={p.name === "Open" ? "text-true-maroon" : ""}>{p.name}</span>
                      </>
                    ) : (
                      <span className="font-semibold">{p.name}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {item.notes.length > 0 && (
              <dl className="mt-2 space-y-1">
                {item.notes.map((n) => (
                  <div key={n.label} className="break-words">
                    <dt className="inline font-semibold">{n.label}: </dt>
                    <dd className="inline">{n.text}</dd>
                  </div>
                ))}
              </dl>
            )}
            {item.key === "prepared_speeches" && item.speeches.length > 0 && (
              <ul className="mt-3 grid gap-3 md:grid-cols-2" aria-label="Speeches">
                {item.speeches.map((s) => (
                  <SpeechCard key={s.speakerSlotId} speech={s} />
                ))}
              </ul>
            )}
            {item.key === "evaluations" && item.speeches.length > 0 && (
              <ul className="mt-2 space-y-1" aria-label="Evaluations">
                {item.speeches.map((s) => (
                  <li key={s.speakerSlotId} className="break-words">
                    <span className="font-semibold">{s.evaluator}</span> evaluates {s.speaker} <span className="text-ink-soft">({s.speakerRole})</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
