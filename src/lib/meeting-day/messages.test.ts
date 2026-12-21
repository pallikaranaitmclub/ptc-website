import { describe, expect, it } from "vitest";
import { RoomError, toRoomError } from "@/lib/feedback/types";
import { DAY_MESSAGES, dayErrorMessage } from "./messages";

/** The meeting-day doors' refusals map to plain messages; database text never shows. */

describe("toRoomError knows the meeting-day reasons", () => {
  it.each([
    [{ code: "PT409", message: "check_in_closed" }, "check_in_closed"],
    [{ code: "PT403", message: "not_meeting_role" }, "not_meeting_role"],
    [{ code: "PT409", message: "sheet_closed" }, "sheet_closed"],
    [{ code: "PT409", message: "not_added_row" }, "not_added_row"],
    [{ code: "PT404", message: "entry_not_found" }, "entry_not_found"],
    [{ code: "PT403", message: "admin_only" }, "admin_only"],
  ])("%j -> %s", (error, reason) => {
    expect(toRoomError(error).reason).toBe(reason);
  });
});

describe("dayErrorMessage", () => {
  it.each([
    [new RoomError("check_in_closed"), DAY_MESSAGES.checkInClosed],
    [new RoomError("not_meeting_role"), DAY_MESSAGES.notMeetingRole],
    [new RoomError("sheet_closed"), DAY_MESSAGES.sheetClosed],
    [new RoomError("not_added_row"), DAY_MESSAGES.notAddedRow],
    [new RoomError("entry_not_found"), DAY_MESSAGES.entryNotFound],
    [new RoomError("admin_only"), DAY_MESSAGES.adminOnly],
    [new RoomError("not_room_host"), "Only this meeting's Toastmaster of the Day or an admin can run its vote."],
    [new RoomError("invalid_input", "phone"), DAY_MESSAGES.phone],
    [new RoomError("invalid_input", "consent"), DAY_MESSAGES.consent],
    [new RoomError("invalid_input", "limits"), DAY_MESSAGES.limits],
    [new RoomError("invalid_input", "duration"), DAY_MESSAGES.duration],
    [new RoomError("rate_limited"), "Please try again in a few minutes."],
    [new Error("boom"), "Sorry, this is not working right now. Please try again."],
  ])("%s", (error, message) => {
    expect(dayErrorMessage(error)).toBe(message);
  });
});
