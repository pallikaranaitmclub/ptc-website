import type { Metadata } from "next";
import { GrammarianSheet } from "@/components/meeting-day/GrammarianSheet";
import { formatInIndia } from "@/lib/datetime";
import { dayErrorMessage } from "@/lib/meeting-day/messages";
import type { GrammarSheet } from "@/lib/meeting-day/types";
import { grammarAddAction, grammarBumpAction, grammarRemoveAction, grammarSaveAction, grammarWordSaveAction } from "../../actions";
import { meetingNumber, NOT_FOUND, Refused, signedInDoors, UNAVAILABLE } from "../_shared";

export const metadata: Metadata = { title: "Grammarian", robots: { index: false, follow: false } };

/**
 * The Grammarian's screen for one meeting: the meeting's Grammarian, its
 * Toastmaster of the Day, or an admin (the database decides). The word of
 * the day, then everyone with a role and the Table Topics names; more can be
 * added.
 */
export default async function GrammarianPage({ params }: PageProps<"/members/meeting/[number]/grammarian">) {
  const number = meetingNumber((await params).number);
  const doors = await signedInDoors();
  if (!doors) return <Refused title="Grammarian" message={UNAVAILABLE} />;
  if (Number.isNaN(number)) return <Refused title="Grammarian" message={NOT_FOUND} />;
  let sheet: GrammarSheet;
  try {
    sheet = await doors.grammarSheet(number);
  } catch (e) {
    return <Refused title="Grammarian" message={dayErrorMessage(e)} />;
  }
  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">Grammarian: Meeting #{sheet.meetingNumber}</h1>
      <p className="mt-2 text-ink-soft">{formatInIndia(sheet.startsAt, "shortDate")}. Tap + each time a speaker uses the word of the day. Each tap is saved at once; notes save when you tap Save notes.</p>
      <div className="mt-6">
        <GrammarianSheet
          meetingNumber={sheet.meetingNumber}
          word={sheet.word}
          rows={sheet.rows}
          saveWord={grammarWordSaveAction.bind(null, sheet.meetingNumber)}
          bump={grammarBumpAction.bind(null, sheet.meetingNumber)}
          save={grammarSaveAction.bind(null, sheet.meetingNumber)}
          add={grammarAddAction.bind(null, sheet.meetingNumber)}
          remove={grammarRemoveAction.bind(null, sheet.meetingNumber)}
        />
      </div>
    </>
  );
}
