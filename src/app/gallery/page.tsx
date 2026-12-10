import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import Image from "next/image";
import Link from "next/link";
import { PageHero } from "@/components/club/PageHero";
import { VisitInvite } from "@/components/club/VisitInvite";
import { emptyClass, h2Class } from "@/components/club/styles";
import { ButtonLink } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";
import { getSiteSettings } from "@/lib/content";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import { BEFORE_CHARTER_PATH } from "@/lib/content/album-paths";
import { getBeforeCharterPhotos, getGalleryAlbums, type GalleryAlbum } from "@/lib/content/gallery";
import { formatInIndia } from "@/lib/datetime";
import { pageMetadata } from "@/lib/page-metadata";

const title = "Photo gallery";
const description = "Photos from the meetings of Pallikaranai Toastmasters Club in Chennai, shared with the agreement of everyone shown.";

export const metadata: Metadata = pageMetadata({ title, description, path: "/gallery" });

async function loadAlbums(): Promise<GalleryAlbum[]> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.photos, CONTENT_TAGS.meetings);
  return getGalleryAlbums();
}

/** A fixed 4:3 frame, so nothing moves while photos load (DESIGN.md 9). */
const frameClass = "relative aspect-[4/3] overflow-hidden rounded-t-card bg-fair-gray";

export default async function GalleryPage() {
  const [albums, beforeCharter, settings] = await Promise.all([loadAlbums(), getBeforeCharterPhotos(), getSiteSettings()]);
  const charterCover = beforeCharter[0];
  return (
    <>
      <PageHero id="gallery-title" eyebrow="Club life" title="Photo gallery">
        <p>Speeches, laughter and learning from our Sunday meetings. Every photo is shared with the agreement of the people in it.</p>
      </PageHero>

      <Section labelledBy="albums-title">
        <h2 id="albums-title" className={h2Class}>
          Meetings in photos
        </h2>
        {albums.length === 0 ? (
          <div className={`mt-8 ${emptyClass}`}>
            <p>There are no photos here yet. Come to a meeting as our guest and see it for yourself.</p>
            <div className="mt-6">
              <ButtonLink href="/visit" variant="primary">
                Visit as a guest
              </ButtonLink>
            </div>
          </div>
        ) : (
          <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {albums.map((a, i) => (
              <li key={a.number}>
                <Link
                  href={`/gallery/${a.number}`}
                  className="group block h-full rounded-card border border-cool-gray bg-white hover:border-loyal-blue"
                  data-testid="album-card"
                >
                  <div className={frameClass}>
                    <Image
                      src={a.cover.src}
                      alt={a.cover.alt}
                      fill
                      sizes="(min-width: 1024px) 352px, (min-width: 640px) 50vw, calc(100vw - 32px)"
                      loading={i < 2 ? "eager" : "lazy"}
                      fetchPriority={i === 0 ? "high" : undefined}
                      className="object-cover"
                    />
                  </div>
                  <div className="p-5">
                    <p className="font-heading text-h3 font-semibold text-loyal-blue group-hover:underline">Meeting #{a.number}</p>
                    <p className="mt-1 text-ink-soft">
                      <time dateTime={a.startsAt}>{formatInIndia(a.startsAt, "date")}</time>
                    </p>
                    {a.theme && <p className="mt-1">Theme: {a.theme}</p>}
                    <p className="mt-2 text-small font-semibold text-true-maroon">{a.count === 1 ? "1 photo" : `${a.count} photos`}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {charterCover && (
        <Section labelledBy="before-charter-title">
          <h2 id="before-charter-title" className={h2Class}>
            Before we chartered
          </h2>
          <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            <li>
              <Link
                href={BEFORE_CHARTER_PATH}
                className="group block h-full rounded-card border border-cool-gray bg-white hover:border-loyal-blue"
                data-testid="before-charter-card"
              >
                <div className={frameClass}>
                  <Image
                    src={charterCover.src}
                    alt={charterCover.alt}
                    fill
                    sizes="(min-width: 1024px) 352px, (min-width: 640px) 50vw, calc(100vw - 32px)"
                    loading="lazy"
                    className="object-cover"
                  />
                </div>
                <div className="p-5">
                  <p className="font-heading text-h3 font-semibold text-loyal-blue group-hover:underline">Open houses, 2024</p>
                  <p className="mt-1 text-ink-soft">How the club began</p>
                  <p className="mt-2 text-small font-semibold text-true-maroon">
                    {beforeCharter.length === 1 ? "1 photo" : `${beforeCharter.length} photos`}
                  </p>
                </div>
              </Link>
            </li>
          </ul>
        </Section>
      )}

      <VisitInvite settings={settings} />
    </>
  );
}
