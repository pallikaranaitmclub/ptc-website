import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    // The admin and member pages are for signed-in people only (they are also noindex).
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/members"] },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
