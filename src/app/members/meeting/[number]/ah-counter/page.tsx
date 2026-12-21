import type { Metadata } from "next";
import { AhSheet } from "@/components/meeting-day/AhSheet";
import { formatInIndia } from "@/lib/datetime";
import { dayErrorMessage } from "@/lib/meeting-day/messages";
import type { AhSheet as Sheet } from "@/lib/meeting-day/types";
import { ahAddAction, ahBumpAction, ahRemoveAction } from "../../actions";
import { meetingNumber, NOT_FOUND, Refused, signedInDoors, UNAVAILABLE } from "../_shared";

export const metadata: Metadata = { title: "Ah-Counter", robots: { index: false, follow: false } };

/**
 * The Ah-Counter's screen for one meeting: the meeting's Ah-Counter, its
 * Toastmaster of the Day, or an admin (the database decides). Rows are
 * everyone with a role and the Table Topics names; more can be added.
 */
export default async function AhCounterPage({ params }: PageProps<"/members/meeting/[number]/ah-counter">) {
  const number = meetingNumber((await params).number);
  const doors = await signedInDoors();
  if (!doors) return <Refused title="Ah-Counter" message={UNAVAILABLE} />;
  if (Number.isNaN(number)) return <Refused title="Ah-Counter" message={NOT_FOUND} />;
  let sheet: Sheet;
  try {
    sheet = await doors.ahSheet(number);
  } catch (e) {
    return <Refused title="Ah-Counter" message={dayErrorMessage(e)} />;
  }
  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">Ah-Counter: Meeting #{sheet.meetingNumber}</h1>
      <p className="mt-2 text-ink-soft">{formatInIndia(sheet.startsAt, "shortDate")}. Tap a word each time you hear it. Every tap is saved.</p>
      <div className="mt-6">
        <AhSheet
          meetingNumber={sheet.meetingNumber}
          rows={sheet.rows}
          bump={ahBumpAction.bind(null, sheet.meetingNumber)}
          add={ahAddAction.bind(null, sheet.meetingNumber)}
          remove={ahRemoveAction.bind(null, sheet.meetingNumber)}
        />
      </div>
    </>
  );
}
