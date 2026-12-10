import type { Faq, SiteSettings } from "@/lib/content/types";
import { fullAddress } from "@/lib/links";

/**
 * /llms.txt (https://llmstxt.org): a short Markdown summary of the club for
 * answer engines, built only from approved settings and answered, published
 * FAQs. No phone numbers or names of people: only the club's public facts.
 */
export function llmsText(settings: SiteSettings, faqs: readonly Faq[], origin: string): string {
  const { club, venue, schedule } = settings;
  const base = origin.replace(/\/$/, "");
  const answered = faqs.filter((f) => !f.isPlaceholder && f.answer);
  const page = (label: string, path: string, note: string) => `- [${label}](${base}${path}): ${note}`;
  return [
    `# ${club.name}`,
    "",
    `> ${club.name} is a public speaking and leadership club in ${venue.locality}, ${venue.city}, India, near Velachery, Medavakkam and OMR. It is part of Toastmasters International (District ${club.district}). Guests are welcome at every meeting.`,
    "",
    "## Key facts",
    "",
    `- Meetings: Every ${schedule.weekday}, ${schedule.startTime} to ${schedule.endTime} (${schedule.timeZoneLabel}). Please arrive by ${schedule.arriveBy}.`,
    `- Venue: ${venue.name}, ${fullAddress(venue)}`,
    `- Toastmasters International club number ${club.number}, District ${club.district}, Division ${club.division}, Area ${club.area}. Chartered ${club.charteredOn}.`,
    "- What members practise: prepared speeches, impromptu speaking (Table Topics), evaluation and leadership roles, through the Toastmasters Pathways learning programme.",
    `- Mission: ${club.mission}`,
    "",
    "## Pages",
    "",
    page("Visit as a guest", "/visit", "how to come to a Sunday meeting as a guest"),
    page("New to Toastmasters?", "/new-to-toastmasters", "what happens at a meeting, and common questions"),
    page("Meetings", "/meetings", "upcoming and past meetings"),
    page("Contact", "/contact", "venue, map and how to reach the club"),
    page("What members say", "/testimonials", "members in their own words"),
    ...(answered.length > 0 ? ["", "## Questions people ask", "", ...answered.flatMap((f) => [`### ${f.question}`, f.answer as string, ""])] : [""]),
  ]
    .join("\n")
    .trimEnd()
    .concat("\n");
}
