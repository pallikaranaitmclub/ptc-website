import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

// Only pages that exist and should be found. Design previews stay out.
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: siteUrl(), changeFrequency: "weekly", priority: 1 }];
}
