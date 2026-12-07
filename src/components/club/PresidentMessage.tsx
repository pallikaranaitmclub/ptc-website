import { h2Class } from "@/components/club/styles";
import { Section } from "@/components/ui/Section";
import type { SiteSettings } from "@/lib/content/types";

/**
 * "A message from our President", from the admin Settings. Shown only with a
 * message, a name and the President's consent (settings.president is null
 * otherwise), and then nothing at all: no placeholder. Plain text only; React
 * escapes it, and the message keeps its line breaks.
 */
export function PresidentMessage({ settings, tone = "fair" }: { settings: SiteSettings; tone?: "white" | "fair" }) {
  const { president, club } = settings;
  if (!president) return null;
  return (
    <Section labelledBy="president-title" tone={tone}>
      <div className="max-w-3xl">
        <h2 id="president-title" className={h2Class}>
          A message from our President
        </h2>
        <blockquote className="mt-6 border-l-4 border-true-maroon pl-4 md:pl-6">
          <p data-testid="president-message" className="whitespace-pre-line md:text-h3-lg md:leading-normal">
            {president.message}
          </p>
        </blockquote>
        <p className="mt-6 font-heading font-semibold text-loyal-blue">{president.name}</p>
        <p className="text-ink-soft">President, {club.name}</p>
      </div>
    </Section>
  );
}
