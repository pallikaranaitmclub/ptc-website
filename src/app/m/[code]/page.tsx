import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Notice } from "@/components/admin/ui";
import { RoomView, type RoomTab } from "@/components/room/RoomView";
import { formatInIndia } from "@/lib/datetime";
import { BALLOT_COOKIE, ballotKey, verifiedBallot } from "@/lib/feedback/ballot";
import { ROOM_MESSAGES } from "@/lib/feedback/messages";
import { roomGate, roomMember } from "@/lib/feedback/runtime";
import { isRoomCode, type MyVote, type PublicRoom } from "@/lib/feedback/types";
import { formLog } from "@/lib/forms/log";
import { dayDoors } from "@/lib/meeting-day/runtime";
import { rateAction, slipAction, voteAction } from "./actions";
import { guestCheckInAction, memberCheckInAction } from "./check-in-actions";

export const metadata: Metadata = { title: "Meeting check-in and feedback" };

const TAB_PARAM: Record<string, RoomTab> = { checkin: "checkin", vote: "vote", slips: "slips", rate: "rate" };

function NotActive() {
  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">Meeting feedback</h1>
      <div className="mt-6">
        <Notice tone="info">{ROOM_MESSAGES.notActive}</Notice>
      </div>
    </>
  );
}

/**
 * /m/<code>: the room of one meeting, opened from the QR code the TMOD shows.
 * An unknown, draft or expired code all say the same thing. Not in the
 * sitemap, never indexed, and not counted in the visitor stats (the code is
 * in the path).
 */
export default async function RoomPage({ params, searchParams }: PageProps<"/m/[code]">) {
  const { code } = await params;
  if (!isRoomCode(code)) return <NotActive />;
  const tabParam = (await searchParams).tab;
  const askedTab = TAB_PARAM[typeof tabParam === "string" ? tabParam : ""];

  const gate = roomGate();
  if (!gate.ok) {
    return (
      <>
        <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">Meeting feedback</h1>
        <div className="mt-6">
          <Notice tone="error">{ROOM_MESSAGES.unavailable}</Notice>
        </div>
      </>
    );
  }
  let room: PublicRoom | null;
  try {
    room = await gate.doors.publicMeetingRoom(code);
  } catch {
    formLog("error", "room_read_failed", {});
    room = null;
  }
  if (!room) return <NotActive />;

  const member = await roomMember();
  // Only a cookie the server signed for this room counts (else the guest passes Turnstile again).
  const ballot = verifiedBallot(ballotKey(gate.gateSecret), code, (await cookies()).get(BALLOT_COOKIE)?.value);
  const hasBallot = ballot !== null;
  let myVotes: MyVote[] = [];
  try {
    if (member) myVotes = await member.memberMyVotes(code);
    else if (hasBallot) myVotes = await gate.doors.roomMyVotes({ gateSecret: gate.gateSecret, code, ballotToken: ballot });
  } catch {
    myVotes = [];
  }

  let checkedInAt: string | null = null;
  if (member && room.checkInOpen) {
    try {
      checkedInAt = (await (await dayDoors())?.memberMyCheckIn(code)) ?? null;
    } catch {
      checkedInAt = null;
    }
  }
  // Check in comes first; once voting has opened the page opens on Vote.
  const initialTab: RoomTab = askedTab ?? (room.votingStatus === "not_open" ? "checkin" : "vote");

  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">Meeting #{room.meetingNumber}</h1>
      <p className="mt-2 text-ink-soft">
        {room.title !== `Meeting #${room.meetingNumber}` ? `${room.title}, ` : ""}
        {formatInIndia(room.startsAt, "shortDate")}
      </p>
      <div className="mt-6">
        <RoomView
          room={room}
          myVotes={myVotes}
          isMember={member !== null}
          hasBallot={hasBallot}
          siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? ""}
          initialTab={initialTab}
          voteAction={voteAction.bind(null, code)}
          slipAction={slipAction.bind(null, code)}
          rateAction={rateAction.bind(null, code)}
          checkedInAt={checkedInAt}
          memberCheckInAction={memberCheckInAction.bind(null, code)}
          guestCheckInAction={guestCheckInAction.bind(null, code)}
        />
      </div>
    </>
  );
}
