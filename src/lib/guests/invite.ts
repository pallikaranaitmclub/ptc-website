/**
 * Invite links (spec "Guest invites and follow-up", pick 1):
 * /visit?m=<meeting number>&by=<invite code>. m picks that meeting's date on
 * the guest form when it is a published upcoming meeting the form offers;
 * by goes to the server with the form, which records who invited the guest
 * (an unknown code is ignored there). Pure, so the browser uses it too.
 */
import { formatCalendarDate } from "@/lib/datetime";
import { isInviteCode } from "@/lib/forms/fields";
import { indiaDate } from "@/lib/forms/visit-dates";

export type InviteMeeting = { number: number; startsAt: string };

/** The India date m points to, or null when it is not a published upcoming meeting on one of the offered dates. */
export function inviteVisitDate(m: string | null, meetings: readonly InviteMeeting[], offeredDates: readonly string[], now: Date): string | null {
  if (!m || !/^[1-9]\d{0,5}$/.test(m)) return null;
  const meeting = meetings.find((x) => x.number === Number(m));
  if (!meeting || Date.parse(meeting.startsAt) <= now.getTime()) return null;
  const date = indiaDate(new Date(meeting.startsAt));
  return offeredDates.includes(date) ? date : null;
}

/** m and by from the page's query string; a by that is not an invite code is dropped. */
export function inviteParams(search: string): { m: string | null; by: string | null } {
  const params = new URLSearchParams(search);
  const by = params.get("by");
  return { m: params.get("m"), by: isInviteCode(by) ? by : null };
}

/** The member's link (or, with no code, the club's general link for posters). */
export function inviteUrl(siteUrl: string, code: string | null, meetingNumber: number | null): string {
  const params = [...(meetingNumber ? [`m=${meetingNumber}`] : []), ...(code ? [`by=${code}`] : [])];
  return `${siteUrl}/visit${params.length > 0 ? `?${params.join("&")}` : ""}`;
}

/** The text behind "Copy for WhatsApp" on My profile. */
export function inviteWhatsappText(input: {
  clubName: string;
  meeting: InviteMeeting | null;
  url: string;
  startTime: string;
  endTime: string;
  venueName: string;
}): string {
  const when = input.meeting
    ? `${formatCalendarDate(indiaDate(new Date(input.meeting.startsAt)))}, ${input.startTime} to ${input.endTime}`
    : `any Sunday, ${input.startTime} to ${input.endTime}`;
  return [
    `Hi! I would like to invite you to ${input.clubName}, a friendly public speaking club.`,
    `Come as my guest: ${when} at ${input.venueName}. Your first two visits are free.`,
    `Please register here: ${input.url}`,
  ].join("\n");
}
