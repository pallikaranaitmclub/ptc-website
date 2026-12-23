import type { Metadata } from "next";
import { pageMetadata } from "@/lib/page-metadata";
import type { ReactNode } from "react";
import { Container } from "@/components/ui/Section";
import { getSiteSettings } from "@/lib/content";
import { telUrl } from "@/lib/links";

export const ensureStatic = "navigation";

const title = "Privacy";
const description =
  "How Pallikaranai Toastmasters Club uses the details you send through this website, how long they are kept and how to ask for them to be removed.";

export const metadata: Metadata = pageMetadata({ title, description, path: "/privacy" });

function Part({ id, heading, children }: { id: string; heading: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-10">
      <h2 id={id} className="text-h3 font-semibold text-loyal-blue md:text-h3-lg">
        {heading}
      </h2>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

const linkClass = "font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline";

export default async function PrivacyPage() {
  const { club, contact } = await getSiteSettings();
  return (
    <Container className="py-14 md:py-24">
      <article className="max-w-2xl">
        <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">Privacy</h1>
        <p className="mt-6 text-ink-soft">What this website collects, why, and how long it is kept. Updated 23 December 2026.</p>

        <Part id="who" heading="Who runs this site">
          {/* Toastmasters International Protocol 4.0, Section 2: "The Club President is the publisher of the club website." */}
          <p>
            {club.name} (club {club.number}, District {club.district}) runs this website. The Club President is the publisher.
          </p>
        </Part>

        <Part id="what" heading="What the forms collect and why">
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>Visit as a guest:</strong> your name, mobile number, email if you give it, the Sunday you plan to come, how you
              heard about us, and which member invited you, if you came through their link. We use them to welcome you and plan the
              meeting. If you give an email, we email you a welcome and a reminder the day before your visit. If you tick &ldquo;Email
              me about future meetings&rdquo;, we also send a thank-you after your visit and an invitation to come again a week later.
              Every email has a link to stop them.
            </li>
            <li>
              <strong>Contact:</strong> your name, your phone number or email, and your message. We use them to reply to you.
            </li>
            <li>
              <strong>RSVP for the 100th Milestone Meeting:</strong> your name, mobile number, email if you give it, whether you are a
              member or a guest, and how many people are coming. We use them to plan the meeting.
            </li>
            <li>
              <strong>Guestbook:</strong> your name, how you know the club if you say, and your wish. No phone number or email.
            </li>
          </ul>
          <p>
            The guest, contact and RSVP forms ask for your agreement first. When you send a guest or contact form, our {contact.role},{" "}
            {contact.name}, gets an email with your details so they can get in touch.
          </p>
          <p>
            Only the club&rsquo;s website admins can see what you send. It never appears on the website, except a guestbook wish, which is
            shown with your name once an admin approves it.
          </p>
        </Part>

        <Part id="how-long" heading="How long we keep it">
          <ul className="list-disc space-y-2 pl-6">
            <li>Guest registrations and contact messages: 12 months.</li>
            <li>RSVPs for club events: 3 months after the meeting.</li>
            <li>Guestbook wishes we decide not to publish: 3 months.</li>
            <li>The record of changes made by admins, which never holds your details: 24 months.</li>
            <li>Visit counts: 13 months.</li>
            <li>Feedback and ratings: 12 months. Votes: 3 months.</li>
            <li>Speech times, filler counts and Grammarian notes: 24 months, seen only by you, that meeting&rsquo;s role holders and admins.</li>
          </ul>
          <p>After that they are deleted automatically.</p>
        </Part>

        <Part id="photos" heading="Photos and member details">
          <p>
            Photos of people, and members&rsquo; details such as a phone number or email, appear on this site only when that person has
            agreed.
          </p>
          <p>
            Members may add their birthday and wedding anniversary, day and month only, so the club can wish them. Only that member and
            admins see them, and the member can clear them at any time.
          </p>
          <p>
            A past meeting&rsquo;s page shows who did which role and who won, with a member&rsquo;s name only when they agreed to be shown on the
            site. Guests are never named there. Each member&rsquo;s own history of roles, speeches and awards is seen only by them and admins.
          </p>
        </Part>

        <Part id="remove" heading="Asking us to remove your details">
          <p>
            To see, correct or remove your details, contact {contact.name} on{" "}
            <a className={linkClass} href={telUrl(contact.phoneDigits)}>
              {contact.phoneDisplay}
            </a>{" "}
            by call or WhatsApp.
          </p>
        </Part>

        <Part id="cookies" heading="Cookies and spam checks">
          <p>This site uses no tracking or advertising cookies.</p>
          <p>
            To keep out spam, the forms use Cloudflare Turnstile, which checks that a person, not a program, is sending them. Cloudflare
            sees technical details such as your IP address for this check. We never store your IP address. We keep only a scrambled code
            made from it, for one day, to stop the same form being sent too many times.
          </p>
          <p>The map on the contact page loads from Google Maps only if you press &ldquo;Show map&rdquo;.</p>
          <p>
            We count visits to this site to see which pages help guests. We record the page, the site that sent you, your device type and
            country. We do not use cookies and never store your IP address. Visit counts are kept for 13 months.
          </p>
        </Part>
      </article>
    </Container>
  );
}
