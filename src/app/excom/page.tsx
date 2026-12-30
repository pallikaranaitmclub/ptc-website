import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import Image from "next/image";
import Link from "next/link";
import { PageHero } from "@/components/club/PageHero";
import { PresidentMessage } from "@/components/club/PresidentMessage";
import { VisitInvite } from "@/components/club/VisitInvite";
import { cardClass, emptyClass, h2Class, linkClass, portraitClass } from "@/components/club/styles";
import { Section } from "@/components/ui/Section";
import { getSiteSettings } from "@/lib/content";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import { getExcom, presidentPortrait } from "@/lib/content/club";
import { mediaUrl } from "@/lib/content/media";
import { termName } from "@/lib/content/officer-terms";
import type { Officer, OfficerTerm, SiteSettings } from "@/lib/content/types";
import { telFromDisplay, telUrl, whatsappUrl } from "@/lib/links";
import { pageMetadata } from "@/lib/page-metadata";

const title = "Our ExCom";
const description = "The Executive Committee of Pallikaranai Toastmasters Club in Chennai: the members who lead the club this term.";

export const metadata: Metadata = pageMetadata({ title, description, path: "/excom" });

async function loadExcom(): Promise<OfficerTerm[]> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.excom, CONTENT_TAGS.people);
  return getExcom();
}

export default async function ExcomPage() {
  const [terms, settings] = await Promise.all([loadExcom(), getSiteSettings()]);
  return (
    <>
      <PageHero id="excom-title" eyebrow={terms[0] ? `Term ${termName(terms[0].termLabel)}` : "Club leadership"} title="Our ExCom">
        <p>The Executive Committee are members who give their time to run the club, welcome guests and help every member grow.</p>
      </PageHero>

      <PresidentMessage settings={settings} portrait={presidentPortrait(terms, settings.club.name, settings.president?.name)} />

      {terms.length === 0 ? (
        <Section labelledBy="officers-title">
          <h2 id="officers-title" className={h2Class}>
            Club officers
          </h2>
          <div className={`mt-8 ${emptyClass}`}>
            <p>The officers for this term will be listed here soon.</p>
          </div>
        </Section>
      ) : (
        terms.map((term, i) => (
          <Section key={term.termLabel} labelledBy={`term-${term.termLabel}`} tone={i % 2 === 0 ? "white" : "fair"}>
            <h2 id={`term-${term.termLabel}`} className={h2Class}>
              {i === 0 ? `ExCom ${termName(term.termLabel)}` : `Earlier term: ${termName(term.termLabel)}`}
            </h2>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {term.officers.map((o) => (
                <OfficerCard key={`${o.role}-${o.name}`} officer={o} />
              ))}
            </ul>
          </Section>
        ))
      )}

      <ContactClub settings={settings} />
      <VisitInvite settings={settings} id="excom-invite-title" />
    </>
  );
}

function OfficerCard({ officer }: { officer: Officer }) {
  // Photo, phone and email are here only when the person switched them on (public_excom masks the rest).
  const photo = mediaUrl(officer.photoPath);
  const tel = officer.phone ? telFromDisplay(officer.phone) : null;
  return (
    <li className={`${cardClass} flex gap-4`}>
      {photo && (
        <Image src={photo} alt={`Photo of ${officer.name}`} width={72} height={72} unoptimized className={`size-18 ${portraitClass}`} />
      )}
      <div className="min-w-0">
        <p className="font-heading text-small font-semibold tracking-wide text-true-maroon uppercase">{officer.role}</p>
        <p className="mt-1 font-heading text-h3 font-semibold text-loyal-blue">{officer.name}</p>
        {/* The officer's own words; the read door sends it only while the person is shown. Plain text, line breaks kept. */}
        {officer.note && (
          <p className="mt-2 whitespace-pre-line break-words" data-testid="officer-note">
            {officer.note}
          </p>
        )}
        {(tel || officer.email) && (
          <ul className="mt-2" aria-label={`Contact ${officer.name}`}>
            {tel && officer.phone && (
              <li>
                <a href={tel} className={`${linkClass} inline-flex min-h-11 items-center`}>
                  Call {officer.phone}
                </a>
              </li>
            )}
            {officer.email && (
              <li>
                <a href={`mailto:${officer.email}`} className={`${linkClass} inline-flex min-h-11 items-center break-all`}>
                  {officer.email}
                </a>
              </li>
            )}
          </ul>
        )}
      </div>
    </li>
  );
}

/** Always shown: the club's contact person from the settings, for anyone with a question. */
function ContactClub({ settings }: { settings: SiteSettings }) {
  const { contact } = settings;
  return (
    <Section labelledBy="contact-club-title" tone="fair">
      <h2 id="contact-club-title" className={h2Class}>
        Contact the club
      </h2>
      <p className="mt-4 max-w-2xl">
        Questions about the club or a visit? {contact.isPlaceholder ? "Send us a message." : `Call or message ${contact.name}, ${contact.role}.`}
      </p>
      <ul className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {!contact.isPlaceholder && (
          <li>
            <a href={telUrl(contact.phoneDigits)} className={`${linkClass} inline-flex min-h-11 items-center`}>
              Call {contact.phoneDisplay}
            </a>
          </li>
        )}
        <li>
          <a href={whatsappUrl(contact.whatsappDigits, contact.whatsappMessage)} className={`${linkClass} inline-flex min-h-11 items-center`}>
            Message us on WhatsApp
          </a>
        </li>
        <li>
          <Link href="/contact" className={`${linkClass} inline-flex min-h-11 items-center`}>
            Send a message
          </Link>
        </li>
      </ul>
    </Section>
  );
}
