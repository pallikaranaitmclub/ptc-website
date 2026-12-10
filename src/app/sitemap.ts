import type { MetadataRoute } from "next";
import { getMeetingNumbers } from "@/lib/content/club";
import { BEFORE_CHARTER_PATH } from "@/lib/content/album-paths";
import { getBeforeCharterPhotos, getGalleryAlbums } from "@/lib/content/gallery";
import { siteUrl } from "@/lib/site";

// Only pages that exist and should be found. Design previews stay out.
// Meeting pages come from the published meetings (cached for a minute).
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const [meetings, albums, beforeCharter] = await Promise.all([getMeetingNumbers(), getGalleryAlbums(), getBeforeCharterPhotos()]);
  return [
    { url: base, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/visit`, changeFrequency: "weekly", priority: 0.9 },
    { url: `${base}/100`, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/meetings`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${base}/new-to-toastmasters`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/table-topics`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/journey`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/wall-of-fame`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${base}/testimonials`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/excom`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/guestbook`, changeFrequency: "daily", priority: 0.6 },
    { url: `${base}/gallery`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${base}/newsletter`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/contact`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/privacy`, changeFrequency: "yearly", priority: 0.3 },
    ...meetings.map((n) => ({ url: `${base}/meetings/${n}`, changeFrequency: "monthly" as const, priority: 0.4 })),
    ...albums.map((a) => ({ url: `${base}/gallery/${a.number}`, changeFrequency: "monthly" as const, priority: 0.4 })),
    ...(beforeCharter.length > 0 ? [{ url: `${base}${BEFORE_CHARTER_PATH}`, changeFrequency: "yearly" as const, priority: 0.3 }] : []),
  ];
}
