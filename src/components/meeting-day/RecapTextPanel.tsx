import { CopyButton } from "@/components/room/CopyButton";
import { recapShareText } from "@/lib/recap/text";
import type { MeetingRecap } from "@/lib/recap/types";

/**
 * "Share the recap" for the TMOD's host screen and the admin meeting page:
 * the WhatsApp text (full names, guests too, for the club's own group) and
 * the LinkedIn text (only names the public may see), each with Copy. Built
 * from member_meeting_recap, so it fills in as winners are saved and
 * people check in.
 */
export function RecapTextPanel({ recap, pageUrl }: { recap: MeetingRecap; pageUrl: string }) {
  const whatsapp = recapShareText(recap, pageUrl, "whatsapp");
  const linkedin = recapShareText(recap, pageUrl, "linkedin");
  return (
    <section aria-labelledby="recap-share" className="space-y-4 rounded-card border border-cool-gray bg-white p-4 sm:p-6" data-testid="recap-share">
      <h2 id="recap-share" className="text-h3 font-semibold text-loyal-blue">
        Share the recap
      </h2>
      <p>
        {recap.ended
          ? "Ready to paste after the meeting. It fills in from the roles, the saved winners and the check-ins."
          : "It fills in as winners are saved and people check in. Share it after the meeting."}
      </p>
      <h3 className="font-semibold">For the club WhatsApp group (full names)</h3>
      <p className="rounded-card bg-fair-gray p-3 text-small whitespace-pre-line" data-testid="recap-whatsapp-text">
        {whatsapp}
      </p>
      <CopyButton text={whatsapp} label="Copy WhatsApp recap" />
      <h3 className="pt-2 font-semibold">For LinkedIn (only names members allowed on the website)</h3>
      <p className="rounded-card bg-fair-gray p-3 text-small whitespace-pre-line" data-testid="recap-linkedin-text">
        {linkedin}
      </p>
      <CopyButton text={linkedin} label="Copy LinkedIn recap" />
    </section>
  );
}
