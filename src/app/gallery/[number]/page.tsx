import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/club/PageHero";
import { VisitInvite } from "@/components/club/VisitInvite";
import { emptyClass, h2Class, linkClass } from "@/components/club/styles";
import { PhotoViewer } from "@/components/gallery/PhotoViewer";
import { Section } from "@/components/ui/Section";
import { getSiteSettings } from "@/lib/content";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import { getAlbum, getGalleryAlbums, groupByKind, type Album } from "@/lib/content/gallery";
import { parseMeetingNumber } from "@/lib/content/meeting-gate";
import { formatInIndia } from "@/lib/datetime";
import { pageMetadata } from "@/lib/page-metadata";

/**
 * One meeting's photos, grouped as Poster, Group photos, Winners and Moments
 * (empty groups hidden). Unknown and draft meeting numbers are not found
 * (src/proxy.ts gives them a real 404). Albums with photos are prerendered;
 * others render on their first visit and are then cached, like the recaps.
 */
export const instant = false;

export async function generateStaticParams(): Promise<{ number: string }[]> {
  const albums = await getGalleryAlbums();
  return albums.length > 0 ? albums.map((a) => ({ number: String(a.number) })) : [{ number: "0" }];
}

async function loadAlbum(number: number): Promise<Album | null> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.photos, CONTENT_TAGS.meetings);
  return getAlbum(number);
}

export async function generateMetadata({ params }: PageProps<"/gallery/[number]">): Promise<Metadata> {
  const number = parseMeetingNumber((await params).number);
  const album = number === null ? null : await loadAlbum(number);
  if (!album) return { title: "Album not found", robots: { index: false } };
  return pageMetadata({
    title: `Photos from Meeting #${album.meeting.number}`,
    description: `Photos from Meeting #${album.meeting.number} of Pallikaranai Toastmasters Club on ${formatInIndia(album.meeting.startsAt, "date")}.`,
    path: `/gallery/${album.meeting.number}`,
  });
}

export default async function AlbumPage({ params }: PageProps<"/gallery/[number]">) {
  const number = parseMeetingNumber((await params).number);
  const album = number === null ? null : await loadAlbum(number);
  if (!album) notFound();
  const settings = await getSiteSettings();
  const { meeting, photos } = album;
  return (
    <>
      <PageHero id="album-title" eyebrow="Photo gallery" title={`Meeting #${meeting.number} photos`}>
        <p>
          <time dateTime={meeting.startsAt}>{formatInIndia(meeting.startsAt, "date")}</time>
          {meeting.theme ? `. Theme: ${meeting.theme}` : ""}
        </p>
      </PageHero>

      <Section labelledBy="photos-title">
        <h2 id="photos-title" className={h2Class}>
          {photos.length === 1 ? "1 photo" : `${photos.length} photos`}
        </h2>
        {photos.length === 0 ? (
          <div className={`mt-8 ${emptyClass}`}>
            <p>No photos from this meeting are on the website yet.</p>
          </div>
        ) : (
          <>
            <p className="mt-2 text-ink-soft">Tap a photo to see it larger.</p>
            <PhotoViewer groups={groupByKind(photos)} />
          </>
        )}
        <p className="mt-10 flex flex-col gap-3 sm:flex-row sm:gap-8">
          <Link href={`/meetings/${meeting.number}`} className={`${linkClass} inline-flex min-h-11 items-center`}>
            About Meeting #{meeting.number}
          </Link>
          <Link href="/gallery" className={`${linkClass} inline-flex min-h-11 items-center`}>
            All photo albums
          </Link>
        </p>
      </Section>

      <VisitInvite settings={settings} />
    </>
  );
}
