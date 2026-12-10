import type { SiteSettings } from "@/lib/content/types";
import { jsonLdScript, organizationJsonLd, websiteJsonLd } from "@/lib/jsonld";
import { siteUrl } from "@/lib/site";

/** The club's schema.org Organization (and, on the home page, the WebSite) for search and answer engines. */
export function OrganizationLd({ settings, withWebsite = false }: { settings: SiteSettings; withWebsite?: boolean }) {
  const origin = siteUrl();
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(organizationJsonLd(settings, `${origin}/`)) }} />
      {withWebsite && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(websiteJsonLd(settings, origin)) }} />}
    </>
  );
}
