import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/club/PageHero";
import { VisitInvite } from "@/components/club/VisitInvite";
import { h2Class, linkClass } from "@/components/club/styles";
import { PhotoViewer } from "@/components/gallery/PhotoViewer";
import { Section } from "@/components/ui/Section";
import { getSiteSettings } from "@/lib/content";
import { BEFORE_CHARTER_PATH } from "@/lib/content/album-paths";
import { getBeforeCharterPhotos, groupByKind } from "@/lib/content/gallery";
import { pageMetadata } from "@/lib/page-metadata";

/**
 * Photos that belong to no meeting: the 2024 open houses and welcomes held
 * before the club was chartered. Not found while there are none, so the
 * gallery never links to an empty album.
 */
export const metadata: Metadata = pageMetadata({
  title: "Before we chartered",
  description: "Photos from the 2024 open houses of Pallikaranai Toastmasters Club in Chennai, held before the club was chartered.",
  path: BEFORE_CHARTER_PATH,
});

export default async function BeforeCharterPage() {
  const [photos, settings] = await Promise.all([getBeforeCharterPhotos(), getSiteSettings()]);
  if (photos.length === 0) notFound();
  return (
    <>
      <PageHero id="album-title" eyebrow="Photo gallery" title="Before we chartered">
        <p>Flyers, welcomes and photos from our 2024 open houses, held before the club was chartered.</p>
      </PageHero>

      <Section labelledBy="photos-title">
        <h2 id="photos-title" className={h2Class}>
          {photos.length === 1 ? "1 photo" : `${photos.length} photos`}
        </h2>
        <p className="mt-2 text-ink-soft">Tap a photo to see it larger.</p>
        <PhotoViewer groups={groupByKind(photos)} />
        <p className="mt-10">
          <Link href="/gallery" className={`${linkClass} inline-flex min-h-11 items-center`}>
            All photo albums
          </Link>
        </p>
      </Section>

      <VisitInvite settings={settings} />
    </>
  );
}
