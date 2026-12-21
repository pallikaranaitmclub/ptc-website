import type { Metadata } from "next";
import { TimerSheet } from "@/components/meeting-day/TimerSheet";
import { formatInIndia } from "@/lib/datetime";
import { dayErrorMessage } from "@/lib/meeting-day/messages";
import type { TimerSheet as Sheet } from "@/lib/meeting-day/types";
import { timerAddAction, timerRemoveAction, timerSaveAction } from "../../actions";
import { meetingNumber, NOT_FOUND, Refused, signedInDoors, UNAVAILABLE } from "../_shared";

export const metadata: Metadata = { title: "Timer", robots: { index: false, follow: false } };

/**
 * The Timer's screen for one meeting: the meeting's Timer, its Toastmaster of
 * the Day, or an admin (the database decides). Rows come from the booked
 * roles and the Table Topics names; the Timer can add more.
 */
export default async function TimerPage({ params }: PageProps<"/members/meeting/[number]/timer">) {
  const number = meetingNumber((await params).number);
  const doors = await signedInDoors();
  if (!doors) return <Refused title="Timer" message={UNAVAILABLE} />;
  if (Number.isNaN(number)) return <Refused title="Timer" message={NOT_FOUND} />;
  let sheet: Sheet;
  try {
    sheet = await doors.timerSheet(number);
  } catch (e) {
    return <Refused title="Timer" message={dayErrorMessage(e)} />;
  }
  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">Timer: Meeting #{sheet.meetingNumber}</h1>
      <p className="mt-2 text-ink-soft">{formatInIndia(sheet.startsAt, "shortDate")}. Under is below green less 30 seconds; over is above red plus 30 seconds.</p>
      <div className="mt-6">
        <TimerSheet
          meetingNumber={sheet.meetingNumber}
          rows={sheet.rows}
          save={timerSaveAction.bind(null, sheet.meetingNumber)}
          add={timerAddAction.bind(null, sheet.meetingNumber)}
          remove={timerRemoveAction.bind(null, sheet.meetingNumber)}
        />
      </div>
    </>
  );
}
