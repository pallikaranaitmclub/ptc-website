"use server";

import { revalidatePath } from "next/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { adminErrorMessage } from "@/lib/admin/messages";
import { refreshPublic } from "@/lib/admin/revalidate";
import { isUuid } from "@/lib/admin/validate";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { cleanRoleText } from "@/lib/roles/roles";
import { missingTemplateRoles } from "@/lib/roles/site-booking";

/**
 * Role slots of one meeting for website booking (20261216090000_site_role_booking.sql),
 * from the meeting's admin screen. One action; the pressed button's intent says what to do:
 * setup (add the template roles the meeting does not have), add, rename, remove (an open slot),
 * assign (holder "person:<id>" or "guest" with guest_name), clear, booking_on, booking_off.
 * Admins are not bound by the members' rules (one role, 24 hours, meeting started).
 */
const text = (fd: FormData, name: string) => {
  const v = fd.get(name);
  return typeof v === "string" ? v : "";
};

const NAME_MAX = 80;
const GUEST_MAX = 100;

export async function roleSlotAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const meetingId = text(fd, "meeting_id");
  if (!isUuid(meetingId)) return failed("That meeting was not found. Please reload the page.");
  const intent = text(fd, "intent");
  const slotId = text(fd, "slot_id");
  const needsSlot = ["rename", "remove", "assign", "clear"].includes(intent);
  if (needsSlot && !isUuid(slotId)) return failed("That role was not found. Please reload the page.");
  const name = cleanRoleText(text(fd, "name"));
  let message: string;
  try {
    switch (intent) {
      case "setup": {
        const { slots } = await gate.data.roleSlots(meetingId);
        const todo = missingTemplateRoles(slots.map((s) => s.roleName));
        await gate.data.addRoleSlots(meetingId, todo);
        message = todo.length === 0 ? "This meeting already has every template role." : `${todo.length} roles added from the template.`;
        break;
      }
      case "add":
      case "rename":
        if (name === "" || [...name].length > NAME_MAX) return failed("Please fix the role name.", { name: `Write the role name, up to ${NAME_MAX} characters.` });
        if (intent === "add") {
          const { slots } = await gate.data.roleSlots(meetingId);
          if (slots.some((s) => cleanRoleText(s.roleName).toLowerCase() === name.toLowerCase())) return failed("This meeting already has a role with that name.");
          await gate.data.addRoleSlots(meetingId, [name]);
          message = `${name} added.`;
        } else {
          await gate.data.renameRoleSlot(slotId, name);
          message = `Renamed to ${name}.`;
        }
        break;
      case "remove":
        await gate.data.removeRoleSlot(slotId);
        message = "Role removed.";
        break;
      case "clear":
        await gate.data.assignRoleSlot(slotId, null);
        message = "Role cleared. It is open again.";
        break;
      case "assign": {
        const holder = text(fd, "holder");
        if (holder === "guest") {
          const guest = text(fd, "guest_name").replace(/\s+/g, " ").trim();
          if (guest === "" || [...guest].length > GUEST_MAX) return failed("Please fix the guest's name.", { guest_name: "Type the guest's name." });
          await gate.data.assignRoleSlot(slotId, { guestName: guest });
        } else if (holder.startsWith("person:") && isUuid(holder.slice(7))) {
          await gate.data.assignRoleSlot(slotId, { personId: holder.slice(7) });
        } else {
          return failed("Choose a person, or Guest and type their name.", { holder: "Choose who has this role." });
        }
        message = "Role assigned.";
        break;
      }
      case "booking_on":
        await gate.data.setRoleBooking(meetingId, "site");
        message = "Members now book this meeting's roles on the website. The T360 roles no longer show for it.";
        break;
      case "booking_off":
        await gate.data.setRoleBooking(meetingId, "t360");
        message = "This meeting is back on T360 booking.";
        break;
      default:
        return failed("Please reload the page and try again.");
    }
  } catch (e) {
    return failed(adminErrorMessage(e));
  }
  refreshPublic(CONTENT_TAGS.meetings);
  revalidatePath(`/admin/meetings/${meetingId}`);
  return done(message);
}
