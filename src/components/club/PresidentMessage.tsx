import Image from "next/image";
import { h2Class } from "@/components/club/styles";
import { Section } from "@/components/ui/Section";
import { mediaUrl } from "@/lib/content/media";
import type { SiteSettings } from "@/lib/content/types";

/**
 * "A message from our President", from the admin Settings. Shown only with a
 * message, a name and the President's consent (settings.president is null
 * otherwise), and then nothing at all: no placeholder. Plain text only; React
 * escapes it, and the message keeps its line breaks. The photo is the one of
 * the person who holds President in the newest term (presidentPortrait in
 * src/lib/content/club.ts), so it shows only with their consent to be shown
 * and to their photo; without one the message shows on its own.
 */
export function PresidentMessage({
  settings,
  portrait = null,
  tone = "fair",
}: {
  settings: SiteSettings;
  portrait?: { photoPath: string; alt: string } | null;
  tone?: "white" | "fair";
}) {
  const { president, club } = settings;
  if (!president) return null;
  const photo = portrait ? mediaUrl(portrait.photoPath) : null;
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
        <div className="mt-6 flex items-center gap-4">
          {photo && portrait && (
            <Image
              src={photo}
              alt={portrait.alt}
              width={80}
              height={80}
              unoptimized
              data-testid="president-photo"
              className="size-20 shrink-0 rounded-full object-cover"
            />
          )}
          <div className="min-w-0">
            <p className="font-heading font-semibold text-loyal-blue">{president.name}</p>
            <p className="text-ink-soft">President, {club.name}</p>
          </div>
        </div>
      </div>
    </Section>
  );
}
