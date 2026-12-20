import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    // The admin and member pages are for signed-in people only, and a meeting
    // room (/m/<code>) is for the people at the meeting (all are also noindex).
    // "/m/", not "/m": a prefix rule "/m" would also block /meetings.
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/members", "/m/"] },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
