import type { Metadata } from "next";
import { pageMetadata } from "@/lib/page-metadata";
import { ContactForm } from "@/components/forms/ContactForm";
import { FormNotAvailable } from "@/components/forms/FormNotAvailable";
import { FormPanel, type FormFrame } from "@/components/forms/FormPanel";
import { MapCard } from "@/components/home/MapCard";
import { buttonClasses, ChatIcon } from "@/components/ui/Button";
import { OrganizationLd } from "@/components/club/OrganizationLd";
import { Container, Section } from "@/components/ui/Section";
import { getSiteSettings } from "@/lib/content";
import { directionsUrl, fullAddress, mapEmbedUrl, telUrl, whatsappUrl } from "@/lib/links";
import { sendContactMessage } from "./actions";

export const ensureStatic = "navigation";

const title = "Contact us in Chennai";
const description =
  "Contact Pallikaranai Toastmasters Club in Chennai: find our Sunday venue in Pallikaranai, call or WhatsApp TM Guru R, or send the club a message.";

export const metadata: Metadata = pageMetadata({ title, description, path: "/contact" });

export default async function ContactPage() {
  const settings = await getSiteSettings();
  const { schedule, venue, contact } = settings;
  const wa = whatsappUrl(contact.whatsappDigits, contact.whatsappMessage);
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
  const frame: FormFrame = { headingId: "message-title", heading: "Send us a message" };
  const rows = [
    { term: "Meetings", value: `Every ${schedule.weekday}, ${schedule.startTime} to ${schedule.endTime} (${schedule.timeZoneLabel})` },
    { term: "Venue", value: venue.name },
    { term: "Address", value: fullAddress(venue) },
  ];

  return (
    <>
      <OrganizationLd settings={settings} />
      <section aria-labelledby="contact-title" className="bg-loyal-blue py-14 text-white md:py-24">
        <Container>
          <h1 id="contact-title" className="text-h1 font-bold md:text-h1-lg">
            Contact us
          </h1>
          <p className="mt-6 max-w-2xl text-body md:text-h3-lg md:leading-normal">
            Questions about visiting or joining? {contact.name}, our {contact.role}, is happy to help.
          </p>
        </Container>
      </section>

      <Section labelledBy="find-title">
        <div className="grid gap-10 md:grid-cols-2 md:gap-12">
          <div>
            <h2 id="find-title" className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
              Find us
            </h2>
            <dl className="mt-8 divide-y divide-cool-gray border-y border-cool-gray">
              {rows.map((row) => (
                <div key={row.term} className="grid gap-1 py-4 sm:grid-cols-[7rem_1fr] sm:gap-4">
                  <dt className="font-semibold text-ink-soft">{row.term}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-6 border-l-4 border-happy-yellow pl-4 font-heading font-semibold text-loyal-blue">
              Please arrive by {schedule.arriveBy}.
            </p>
            <h2 className="mt-10 text-h3 font-semibold text-loyal-blue md:text-h3-lg">
              Talk to {contact.name}
            </h2>
            <p className="mt-2 text-ink-soft">{contact.role}</p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <a href={wa} className={buttonClasses("secondary")}>
                <ChatIcon />
                Chat on WhatsApp
              </a>
              <a href={telUrl(contact.phoneDigits)} className={buttonClasses("secondary")}>
                Call {contact.phoneDisplay}
              </a>
            </div>
          </div>
          <MapCard embedUrl={mapEmbedUrl(venue)} directionsUrl={directionsUrl(venue)} venueName={venue.name} />
        </div>
      </Section>

      <Section labelledBy="message-title" tone="fair">
        <div className="mx-auto max-w-2xl">
          {siteKey ? (
            <ContactForm
              action={sendContactMessage}
              siteKey={siteKey}
              frame={frame}
              contactName={contact.name}
              whatsappDigits={contact.whatsappDigits}
              whatsappMessage={contact.whatsappMessage}
            />
          ) : (
            <FormPanel {...frame}>
              <FormNotAvailable whatsappHref={wa} />
            </FormPanel>
          )}
        </div>
      </Section>
    </>
  );
}
