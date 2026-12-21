import { hostErrorMessage, ROOM_MESSAGES } from "@/lib/feedback/messages";
import { isRoomError } from "@/lib/feedback/types";
import { MESSAGES } from "@/lib/forms/fields";

/** The words of the check-in tab, the attendance panel and the Timer's, Ah-Counter's and Grammarian's screens. Plain, short, no database text. */
export const DAY_MESSAGES = {
  checkInClosed: "Check-in is closed. It opens on the meeting day.",
  checkedIn: "You're checked in.",
  alreadyIn: "You're already checked in.",
  notMeetingRole: "Only this meeting's role holder, its Toastmaster of the Day or an admin can open this screen.",
  sheetClosed: "This screen takes entries from the meeting day to 7 days after. Please ask an admin.",
  notAddedRow: "Only rows added by hand can be removed.",
  entryNotFound: "That row was not found. Please reload the page.",
  adminOnly: "Only an admin can take someone off the attendance.",
  phone: MESSAGES.phoneInvalid,
  consent: MESSAGES.guestConsent,
  name: MESSAGES.nameRequired,
  email: MESSAGES.emailInvalid,
  limits: "Please enter green, yellow and red as m:ss, each up to 60 minutes, in that order.",
  duration: "Please enter the time as m:ss, for example 6:12.",
  rowName: "Please enter a name of up to 100 characters.",
  chooseKind: "Please choose the type.",
  saved: "Saved.",
  stopwatchUnsaved: "The time is in the box below. Tap Save time to try again.",
  notSaved: "Not saved. Please check your connection and tap again.",
  wordOfDay: "Please enter the word of the day, up to 50 characters.",
  meaning: "Please keep the meaning to 200 characters.",
  example: "Please keep the example to 200 characters.",
  wordUses: "Please enter a number from 0 to 99.",
  note: "Please keep each note to 300 characters.",
} as const;

function fieldMessage(detail: string | null): string | null {
  switch (detail) {
    case "phone":
      return DAY_MESSAGES.phone;
    case "consent":
      return DAY_MESSAGES.consent;
    case "full_name":
      return DAY_MESSAGES.name;
    case "email":
      return DAY_MESSAGES.email;
    case "limits":
      return DAY_MESSAGES.limits;
    case "duration":
      return DAY_MESSAGES.duration;
    case "name":
      return DAY_MESSAGES.rowName;
    case "kind":
      return DAY_MESSAGES.chooseKind;
    case "word_of_day":
      return DAY_MESSAGES.wordOfDay;
    case "meaning":
      return DAY_MESSAGES.meaning;
    case "example":
      return DAY_MESSAGES.example;
    case "word_uses":
      return DAY_MESSAGES.wordUses;
    case "good_use":
    case "to_improve":
      return DAY_MESSAGES.note;
    case "row_key":
    case "word":
    case "delta":
      return DAY_MESSAGES.entryNotFound;
    default:
      return null;
  }
}

/** What anyone sees when a meeting-day door refuses. */
export function dayErrorMessage(error: unknown): string {
  if (!isRoomError(error)) return ROOM_MESSAGES.unavailable;
  switch (error.reason) {
    case "check_in_closed":
      return DAY_MESSAGES.checkInClosed;
    case "not_meeting_role":
      return DAY_MESSAGES.notMeetingRole;
    case "sheet_closed":
      return DAY_MESSAGES.sheetClosed;
    case "not_added_row":
      return DAY_MESSAGES.notAddedRow;
    case "entry_not_found":
      return DAY_MESSAGES.entryNotFound;
    case "admin_only":
      return DAY_MESSAGES.adminOnly;
    case "invalid_input":
      return fieldMessage(error.detail) ?? hostErrorMessage(error);
    default:
      return hostErrorMessage(error);
  }
}
