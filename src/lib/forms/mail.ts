import { formatCalendarDate, formatInIndia } from "@/lib/datetime";
import { ATTENDEE_TYPES, type RsvpInput } from "./celebration-fields";
import type { ContactInput, GuestInput } from "./fields";

/**
 * Alert emails to the Vice President Membership. Sent with Resend's REST
 * API (https://resend.com/docs/api-reference/emails/send-email) through a
 * small interface, so tests use a fake transport and no SDK is needed.
 */

/** content: the file in base64 (https://resend.com/docs/dashboard/emails/attachments). */
export type MailAttachment = { filename: string; content: string };
export type MailMessage = { from: string; to: string; subject: string; text: string; attachments?: MailAttachment[] };

export interface MailTransport {
  send(message: MailMessage): Promise<void>;
}

export const RESEND_URL = "https://api.resend.com/emails";

export function resendTransport(apiKey: string, fetchImpl: typeof fetch = fetch): MailTransport {
  return {
    async send(message) {
      const res = await fetchImpl(RESEND_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: message.from, to: [message.to], subject: message.subject, text: message.text, ...(message.attachments ? { attachments: message.attachments } : {}) }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`Resend answered ${res.status}`);
    },
  };
}

function sentAt(now: Date): string {
  const iso = now.toISOString();
  return `${formatInIndia(iso, "date")}, ${formatInIndia(iso, "time")} India time`;
}

/** Keep user text on its own lines; never let it reach a header. */
function oneLine(value: string | null): string {
  return (value ?? "not given").replace(/[\r\n]+/g, " ");
}

export function guestAlert(input: GuestInput, now: Date, addresses: { from: string; to: string }): MailMessage {
  const date = formatCalendarDate(input.visit_date ?? "");
  return {
    ...addresses,
    subject: `New guest for ${date}`,
    text: [
      "A guest has registered on the club website.",
      "",
      `Name: ${oneLine(input.full_name)}`,
      `Phone: ${oneLine(input.phone)}`,
      `Email: ${oneLine(input.email)}`,
      `Visit date: ${date}`,
      `Heard about us from: ${oneLine(input.heard_from)}`,
      `Sent: ${sentAt(now)}`,
      "",
      "Please say hello on WhatsApp before Sunday.",
    ].join("\n"),
  };
}

export function contactAlert(input: ContactInput, now: Date, addresses: { from: string; to: string }): MailMessage {
  return {
    ...addresses,
    subject: "New message from the club website",
    text: [
      "Someone sent a message through the club website.",
      "",
      `Name: ${oneLine(input.full_name)}`,
      `Phone: ${oneLine(input.phone)}`,
      `Email: ${oneLine(input.email)}`,
      `Sent: ${sentAt(now)}`,
      "",
      "Message:",
      input.message ?? "",
    ].join("\n"),
  };
}

export function rsvpAlert(input: RsvpInput, meetingNumber: number, now: Date, addresses: { from: string; to: string }): MailMessage {
  const comingAs = ATTENDEE_TYPES.find((t) => t.value === input.attendee_type)?.label ?? input.attendee_type;
  return {
    ...addresses,
    subject: `New RSVP for meeting #${meetingNumber}: ${oneLine(input.full_name)} (${input.party_size})`,
    text: [
      `Someone has RSVPed for meeting #${meetingNumber} on the club website.`,
      "",
      `Name: ${oneLine(input.full_name)}`,
      `Phone: ${oneLine(input.phone)}`,
      `Email: ${oneLine(input.email)}`,
      `Coming as: ${comingAs}`,
      `People: ${input.party_size}`,
      `Sent: ${sentAt(now)}`,
      "",
      "All RSVPs are in Admin, under RSVPs.",
    ].join("\n"),
  };
}
