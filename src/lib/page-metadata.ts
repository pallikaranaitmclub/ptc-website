import type { Metadata } from "next";
import { shareImageAlt, shareImageSize } from "@/lib/share-image-meta";

const SITE_NAME = "Pallikaranai Toastmasters Club";

/**
 * Title, description, canonical and sharing tags for an inner page. Pages
 * that set openGraph do not inherit the root share image, so it is named here.
 */
export function pageMetadata({ title, description, path, absolute = false }: { title: string; description: string; path: string; absolute?: boolean }): Metadata {
  const fullTitle = absolute ? title : `${title} | ${SITE_NAME}`;
  const image = { url: "/opengraph-image", ...shareImageSize, alt: shareImageAlt };
  return {
    title: absolute ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    openGraph: { title: fullTitle, description, url: path, siteName: SITE_NAME, locale: "en_IN", type: "website", images: [image] },
    twitter: { card: "summary_large_image", title: fullTitle, description, images: [{ ...image, url: "/twitter-image" }] },
  };
}
