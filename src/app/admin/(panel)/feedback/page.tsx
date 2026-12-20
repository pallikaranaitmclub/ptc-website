import type { Metadata } from "next";
import Link from "next/link";
import { DeleteButton } from "@/components/admin/ClubForms";
import { EmptyState, Notice, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { buttonClasses } from "@/components/ui/Button";
import { formatInIndia } from "@/lib/datetime";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { deleteFeedbackSlip, deleteMeetingRating } from "../../_actions/feedback";
import { adminPageData, one } from "../../_lib";

export const metadata: Metadata = { title: "Feedback" };

const COME_AGAIN = { yes: "Yes", maybe: "Maybe", no: "No" } as const;

/**
 * Meeting ratings and feedback slips from the meeting rooms (/m/<code>):
 * the average per meeting, then each rating and slip, newest first, for all
 * meetings or one. Who wrote a slip or a rating is never stored; a name shows
 * only when the writer typed one. Admins can delete one that is abusive.
 */
export default async function FeedbackPage({ searchParams }: PageProps<"/admin/feedback">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const wanted = Number(one((await searchParams).meeting) ?? "");
  const [summary, meetings] = await Promise.all([admin.data.ratingSummary().catch(() => null), admin.data.listMeetings().catch(() => [])]);
  const meeting = Number.isInteger(wanted) && wanted > 0 ? (meetings.find((m) => m.number === wanted) ?? null) : null;
  const list = await admin.data.listFeedback(meeting?.id ?? null).catch(() => null);
  const withFeedback = [...new Set([...(summary ?? []).map((s) => s.meetingNumber), ...(list?.slips ?? []).flatMap((s) => (s.meetingNumber ? [s.meetingNumber] : []))])].sort((a, b) => b - a);

  return (
    <div className="space-y-10">
      <PageHeading
        title="Feedback"
        intro="Meeting ratings and feedback slips from the QR code shown at each meeting. A slip goes only to its speaker (on their My profile). Delete one only if it is abusive."
      />

      <section aria-labelledby="summary-title" className="space-y-4">
        <h2 id="summary-title" className="text-h3 font-semibold text-loyal-blue md:text-h3-lg">
          Ratings by meeting
        </h2>
        {summary === null ? (
          <Notice tone="error">{ADMIN_MESSAGES.unavailable}</Notice>
        ) : summary.length === 0 ? (
          <EmptyState>No ratings yet. On meeting day, open the meeting in Meetings and choose &quot;Run voting and feedback&quot; to show the QR code.</EmptyState>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2" aria-label="Ratings by meeting">
            {summary.map((s) => (
              <li key={s.meetingId} className={`${cardClass} space-y-1`} data-testid="rating-summary">
                <p className="font-heading font-semibold text-ink">
                  Meeting #{s.meetingNumber}, {formatInIndia(s.startsAt, "shortDate")}
                </p>
                <p>
                  <span className="font-semibold">{s.averageStars.toFixed(1)}</span> stars on average from {s.ratings} {s.ratings === 1 ? "rating" : "ratings"}
                </p>
                <p className="text-small text-ink-soft">
                  Members {s.memberRatings}, guests {s.guestRatings}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <nav aria-label="Show feedback by meeting">
        <ul className="flex flex-wrap gap-2">
          <li>
            <Link href="/admin/feedback" aria-current={meeting === null ? "page" : undefined} className={buttonClasses(meeting === null ? "primary" : "secondary", "min-h-11 px-4 py-2 text-small")}>
              All meetings
            </Link>
          </li>
          {withFeedback.map((n) => (
            <li key={n}>
              <Link
                href={`/admin/feedback?meeting=${n}`}
                aria-current={meeting?.number === n ? "page" : undefined}
                className={buttonClasses(meeting?.number === n ? "primary" : "secondary", "min-h-11 px-4 py-2 text-small")}
              >
                Meeting #{n}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {list === null ? (
        <Notice tone="error">{ADMIN_MESSAGES.unavailable}</Notice>
      ) : (
        <>
          <section aria-labelledby="ratings-title" className="space-y-4">
            <h2 id="ratings-title" className="text-h3 font-semibold text-loyal-blue md:text-h3-lg">
              Ratings{meeting ? ` for Meeting #${meeting.number}` : ""} ({list.ratings.length})
            </h2>
            {list.ratings.length === 0 ? (
              <EmptyState>No ratings here yet.</EmptyState>
            ) : (
              <ul className="space-y-3" aria-label="Ratings">
                {list.ratings.map((r) => (
                  <li key={r.id} className={`${cardClass} space-y-2`} data-testid="rating-row">
                    <p className="font-heading font-semibold text-ink">
                      {r.stars} {r.stars === 1 ? "star" : "stars"}, Meeting #{r.meetingNumber ?? "?"}, {r.isMember ? "member" : "guest"}
                    </p>
                    {r.enjoyed && <p className="whitespace-pre-line"><span className="font-semibold">Enjoyed: </span>{r.enjoyed}</p>}
                    {r.improve && <p className="whitespace-pre-line"><span className="font-semibold">Improve: </span>{r.improve}</p>}
                    {r.comeAgain && <p><span className="font-semibold">Would come again: </span>{COME_AGAIN[r.comeAgain]}</p>}
                    <p className="text-small text-ink-soft">
                      From {r.name ?? "Anonymous"}, {formatInIndia(r.createdAt, "shortDate")}
                    </p>
                    <DeleteButton id={r.id} action={deleteMeetingRating} what="rating" name={`${r.stars} stars, ${r.name ?? "anonymous"}`} note="This removes the rating for good. It cannot be undone." />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="slips-title" className="space-y-4">
            <h2 id="slips-title" className="text-h3 font-semibold text-loyal-blue md:text-h3-lg">
              Feedback slips{meeting ? ` for Meeting #${meeting.number}` : ""} ({list.slips.length})
            </h2>
            {list.slips.length === 0 ? (
              <EmptyState>No feedback slips here yet.</EmptyState>
            ) : (
              <ul className="space-y-3" aria-label="Feedback slips">
                {list.slips.map((s) => (
                  <li key={s.id} className={`${cardClass} space-y-2`} data-testid="slip-row">
                    <p className="font-heading font-semibold text-ink">
                      To {s.speakerName ?? "a speaker no longer listed"}, Meeting #{s.meetingNumber ?? "?"}
                    </p>
                    {s.wentWell && <p className="whitespace-pre-line"><span className="font-semibold">What worked well: </span>{s.wentWell}</p>}
                    {s.tryNext && <p className="whitespace-pre-line"><span className="font-semibold">One thing to try next time: </span>{s.tryNext}</p>}
                    <p className="text-small text-ink-soft">
                      From {s.writerName ?? "Anonymous"}, {formatInIndia(s.createdAt, "shortDate")}
                    </p>
                    <DeleteButton id={s.id} action={deleteFeedbackSlip} what="slip" name={`to ${s.speakerName ?? "a speaker"}`} note="This removes the slip for good, also from the speaker's My profile. It cannot be undone." />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      <p className="text-small text-ink-soft">
        To run the vote for a meeting, open it in{" "}
        <Link href="/admin/meetings" className={`${linkClass} inline-flex min-h-11 items-center`}>
          Meetings
        </Link>
        .
      </p>
    </div>
  );
}
