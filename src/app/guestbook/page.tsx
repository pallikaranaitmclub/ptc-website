import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import Link from "next/link";
import { FormNotAvailable } from "@/components/forms/FormNotAvailable";
import { FormPanel, type FormFrame } from "@/components/forms/FormPanel";
import { GuestbookForm } from "@/components/forms/GuestbookForm";
import { WishList } from "@/components/guestbook/WishList";
import { Container, Eyebrow, Section } from "@/components/ui/Section";
import { buttonClasses } from "@/components/ui/Button";
import { getSiteSettings } from "@/lib/content";
import { getWishPage, parseWishPage } from "@/lib/content/wishes";
import type { WishPage } from "@/lib/content/types";
import { whatsappUrl } from "@/lib/links";
import { pageMetadata } from "@/lib/page-metadata";
import { sendWish } from "./actions";

// The list depends on ?page=, so this page renders per request (no static
// shell, so it also works without JavaScript); the wishes are cached for a minute.
export const instant = false;

const title = "Guestbook";
const description =
  "Leave a wish for the 100th Milestone Meeting of Pallikaranai Toastmasters Club in Chennai, and read the wishes of members, guests and friends.";

export const metadata: Metadata = pageMetadata({ title, description, path: "/guestbook" });

async function cachedWishPage(page: number): Promise<WishPage | null> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.guestbook);
  return getWishPage(page);
}

const linkClass = "font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline";

const WISH_FRAME: FormFrame = { headingId: "wish-form-title", heading: "Leave a wish" };

export default async function GuestbookPage({ searchParams }: PageProps<"/guestbook">) {
  const page = parseWishPage((await searchParams).page);
  const [data, settings] = await Promise.all([cachedWishPage(page), getSiteSettings()]);
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
  const { contact } = settings;

  return (
    <>
      <section aria-labelledby="guestbook-title" className="bg-loyal-blue py-14 text-white md:py-24">
        <Container>
          <Eyebrow className="text-happy-yellow">100th Milestone Meeting</Eyebrow>
          <h1 id="guestbook-title" className="mt-4 text-h1 font-bold md:text-h1-lg">
            Guestbook
          </h1>
          <p className="mt-6 max-w-2xl text-body md:text-h3-lg md:leading-normal">
            Wishes for our 100th Milestone Meeting, from members, guests and friends. Each wish appears here after a club admin
            approves it.
          </p>
        </Container>
      </section>
      <div aria-hidden="true" className="flex h-2">
        <div className="flex-3 bg-true-maroon" />
        <div className="flex-1 bg-happy-yellow" />
      </div>

      <Section id="leave-a-wish" labelledBy="wish-form-title" tone="fair">
        <div className="mx-auto max-w-2xl">
          {siteKey ? (
            <GuestbookForm action={sendWish} siteKey={siteKey} frame={WISH_FRAME} whatsappDigits={contact.whatsappDigits} />
          ) : (
            <FormPanel {...WISH_FRAME}>
              <FormNotAvailable whatsappHref={whatsappUrl(contact.whatsappDigits, contact.whatsappMessage)} />
            </FormPanel>
          )}
        </div>
      </Section>

      <Section id="wishes" labelledBy="wishes-title">
        <h2 id="wishes-title" className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
          {page > 1 ? `Wishes, page ${page}` : "Wishes"}
        </h2>
        <div className="mt-8">
          <Wishes data={data} page={page} />
        </div>
      </Section>
    </>
  );
}

function Wishes({ data, page }: { data: WishPage | null; page: number }) {
  if (data === null) {
    return <p>Wishes cannot be shown right now. Please try again in a little while.</p>;
  }
  if (data.wishes.length === 0) {
    return page > 1 ? (
      <p>
        There are no more wishes to show.{" "}
        <Link href="/guestbook" className={linkClass}>
          Back to the newest wishes
        </Link>
        .
      </p>
    ) : (
      <div className="rounded-card border border-cool-gray bg-fair-gray p-6 md:p-8">
        <p className="font-heading text-h3 font-semibold text-loyal-blue md:text-h3-lg">Be the first to leave a wish.</p>
        <p className="mt-2">
          <a href="#leave-a-wish" className={linkClass}>
            Write a wish for our 100th Milestone Meeting
          </a>
        </p>
      </div>
    );
  }
  return (
    <>
      <WishList wishes={data.wishes} label="Wishes" />
      <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center">
        {data.hasMore && (
          <Link href={`/guestbook?page=${page + 1}#wishes`} className={buttonClasses("secondary")}>
            Show more wishes
          </Link>
        )}
        {page > 1 && (
          <Link href="/guestbook" className={`inline-flex min-h-12 items-center px-2 ${linkClass}`}>
            Back to the newest wishes
          </Link>
        )}
      </div>
    </>
  );
}
