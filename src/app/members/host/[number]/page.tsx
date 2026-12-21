import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Notice, linkClass } from "@/components/admin/ui";
import { CopyButton } from "@/components/room/CopyButton";
import { buttonClasses } from "@/components/ui/Button";
import { AttendancePanel } from "@/components/meeting-day/AttendancePanel";
import { RecapTextPanel } from "@/components/meeting-day/RecapTextPanel";
import { HostPanel } from "@/components/room/HostPanel";
import { formatInIndia } from "@/lib/datetime";
import { roomUrl, roomWhatsappText } from "@/lib/feedback/links";
import { hostErrorMessage, ROOM_MESSAGES } from "@/lib/feedback/messages";
import { roomSession } from "@/lib/feedback/runtime";
import type { HostRoom, VoteResult } from "@/lib/feedback/types";
import { qrSvg } from "@/lib/guests/qr";
import { daySession } from "@/lib/meeting-day/runtime";
import type { Attendance } from "@/lib/meeting-day/types";
import type { MeetingRecap } from "@/lib/recap/types";
import { siteUrl } from "@/lib/site";
import { readWeeklyConfig } from "@/lib/weekly/config";
import {
  addCandidateAction,
  fillCandidatesAction,
  hostResultsAction,
  removeCandidateAction,
  renameCandidateAction,
  saveWinnerAction,
  setVotingAction,
} from "../actions";
import { markPresentAction } from "../../meeting/actions";

export const metadata: Metadata = { title: "Run voting" };

function Refused({ message }: { message: string }) {
  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">Run voting</h1>
      <div className="mt-6 space-y-4">
        <Notice tone="error">{message}</Notice>
        <Link href="/members" className={`${linkClass} inline-flex min-h-11 items-center`}>
          Back to My profile
        </Link>
      </div>
    </>
  );
}

/**
 * The host screen of one meeting, for its Toastmaster of the Day and for
 * admins (both are signed in with Supabase Auth; the database decides who
 * hosts). The room QR code and link, the names, open and close, live
 * results and the winners.
 */
export default async function HostPage({ params }: PageProps<"/members/host/[number]">) {
  const { number: raw } = await params;
  const number = /^\d{1,6}$/.test(raw) ? Number(raw) : NaN;
  const session = await roomSession();
  if (session.state === "signed_out" || session.state === "not_configured") redirect("/members/login");
  if (session.state !== "signed_in") return <Refused message={ROOM_MESSAGES.unavailable} />;
  if (!Number.isInteger(number) || number < 1) return <Refused message={ROOM_MESSAGES.meetingNotFound} />;

  let room: HostRoom;
  let results: VoteResult[];
  try {
    [room, results] = await Promise.all([session.doors.memberMeetingRoom(number), session.doors.voteResults(number)]);
  } catch (e) {
    return <Refused message={hostErrorMessage(e)} />;
  }
  // Attendance comes from the meeting-day doors; a failure leaves the rest of the screen working.
  const day = await daySession();
  let attendance: Attendance | null = null;
  let recap: MeetingRecap | null = null;
  if (day.state === "signed_in") [attendance, recap] = await Promise.all([day.doors.attendance(number).catch(() => null), day.doors.meetingRecap(number).catch(() => null)]);
  const base = readWeeklyConfig(process.env).siteUrl ?? siteUrl();
  const url = roomUrl(base, room.roomCode);
  const text = roomWhatsappText(room.meetingNumber, url);
  const svg = await qrSvg(url, `QR code for Meeting #${room.meetingNumber} voting and feedback`);
  const bind = <A extends unknown[], R>(fn: (n: number, ...a: A) => R) => fn.bind(null, room.meetingNumber) as (...a: A) => R;

  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">Run voting: Meeting #{room.meetingNumber}</h1>
      <p className="mt-2 text-ink-soft">
        {room.title !== `Meeting #${room.meetingNumber}` ? `${room.title}, ` : ""}
        {formatInIndia(room.startsAt, "shortDate")}
      </p>

      <section aria-labelledby="room-link" className="mt-8 space-y-4 rounded-card border border-cool-gray bg-white p-4 sm:p-6">
        <h2 id="room-link" className="text-h3 font-semibold text-loyal-blue">
          Show this QR code
        </h2>
        <p>Everyone in the room scans it to vote, write feedback slips and rate the meeting. It works on the meeting day and for 7 days after.</p>
        <div className="w-full max-w-64 border border-cool-gray bg-white p-2" data-testid="room-qr" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="font-semibold break-all" data-testid="room-link">
          {url}
        </p>
        <CopyButton text={url} label="Copy link" />
        <p className="rounded-card bg-fair-gray p-3 text-small whitespace-pre-line" data-testid="room-whatsapp-text">
          {text}
        </p>
        <CopyButton text={text} label="Copy for WhatsApp" />
      </section>

      <nav aria-label="Meeting-day screens" className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link href={`/members/meeting/${room.meetingNumber}/timer`} className={buttonClasses("secondary", "w-full sm:w-auto")}>
          Timer&apos;s screen
        </Link>
        <Link href={`/members/meeting/${room.meetingNumber}/ah-counter`} className={buttonClasses("secondary", "w-full sm:w-auto")}>
          Ah-Counter&apos;s screen
        </Link>
        <Link href={`/members/meeting/${room.meetingNumber}/grammarian`} className={buttonClasses("secondary", "w-full sm:w-auto")}>
          Grammarian&apos;s screen
        </Link>
      </nav>

      <div className="mt-8">
        {attendance ? (
          <AttendancePanel attendance={attendance} mode="host" markPresent={bind(markPresentAction)} />
        ) : (
          <Notice tone="info">The attendance could not be read right now. Please reload the page.</Notice>
        )}
      </div>

      <div className="mt-8">
        <HostPanel
          room={room}
          initialResults={results}
          actions={{
            fill: bind(fillCandidatesAction),
            add: bind(addCandidateAction),
            rename: bind(renameCandidateAction),
            remove: bind(removeCandidateAction),
            setVoting: bind(setVotingAction),
            saveWinner: bind(saveWinnerAction),
            results: bind(hostResultsAction),
          }}
        />
      </div>

      {recap && (
        <div className="mt-8">
          <RecapTextPanel recap={recap} pageUrl={`${base}/meetings/${room.meetingNumber}`} />
        </div>
      )}
    </>
  );
}
