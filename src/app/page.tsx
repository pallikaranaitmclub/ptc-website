import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { HomeView } from "@/components/home/HomeView";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import { loadHomeData } from "@/components/home/load";
import { jsonLdScript, organizationJsonLd } from "@/lib/jsonld";
import { siteUrl } from "@/lib/site";

// The whole page must come from the static prerender (checked at build time).
export const ensureStatic = "navigation";

const title = "Toastmasters Pallikaranai: a public speaking club in Chennai";
const description =
  "Pallikaranai Toastmasters Club is a friendly public speaking club in Chennai. Join Toastmasters Pallikaranai as a guest any Sunday, 4:00 PM to 6:00 PM.";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: "/" },
  openGraph: { title, description, url: "/", siteName: "Pallikaranai Toastmasters Club", locale: "en_IN", type: "website" },
  twitter: { card: "summary_large_image", title, description },
};

export default async function HomePage() {
  "use cache";
  // At most a minute old; admin saves refresh it at once (src/lib/admin/revalidate.ts).
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.settings, CONTENT_TAGS.meetings, CONTENT_TAGS.testimonials, CONTENT_TAGS.people, CONTENT_TAGS.photos, CONTENT_TAGS.excom);
  const data = await loadHomeData();
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(organizationJsonLd(data.settings, `${siteUrl()}/`)) }}
      />
      <HomeView data={data} />
    </>
  );
}
