/** The room link the QR code opens: <site>/m/<code>, optionally straight to a tab. */
export function roomUrl(siteUrl: string, code: string, tab?: "vote" | "slips" | "rate"): string {
  return `${siteUrl.replace(/\/+$/, "")}/m/${code}${tab ? `?tab=${tab}` : ""}`;
}

/** The text the host pastes into the meeting's WhatsApp group. */
export function roomWhatsappText(meetingNumber: number, url: string): string {
  return [`Meeting #${meetingNumber}: vote for the best speakers, write feedback slips and rate the meeting here:`, url].join("\n");
}

const DAY_MS = 86_400_000;
const indiaYmd = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);

/**
 * The "Rate the meeting" link for a guest's thank-you: the room of the
 * published meeting on the India date the guest came, while that room still
 * takes ratings (up to 7 days after). null when there is no such meeting,
 * or the link has stopped working.
 */
export function rateUrlFor(
  codes: readonly { startsAt: string; code: string }[],
  cameOn: string | null,
  now: Date,
  siteUrl: string,
): string | null {
  if (!cameOn) return null;
  const room = codes.find((c) => indiaYmd(new Date(c.startsAt)) === cameOn);
  return room ? rateUrlForRoom(room.code, cameOn, now, siteUrl) : null;
}

/** The same link for a room already known (guest_job_state's room_code), while it takes ratings. */
export function rateUrlForRoom(code: string | null | undefined, cameOn: string | null, now: Date, siteUrl: string): string | null {
  if (!code || !cameOn) return null;
  const today = indiaYmd(now);
  const lastDay = new Date(Date.parse(`${cameOn}T00:00:00Z`) + 7 * DAY_MS).toISOString().slice(0, 10);
  if (today < cameOn || today > lastDay) return null;
  return roomUrl(siteUrl, code, "rate");
}
