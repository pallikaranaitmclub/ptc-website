import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

// Only pages that exist and should be found. Design previews stay out.
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return [
    { url: base, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/visit`, changeFrequency: "weekly", priority: 0.9 },
    { url: `${base}/100`, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/guestbook`, changeFrequency: "daily", priority: 0.6 },
    { url: `${base}/contact`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/privacy`, changeFrequency: "yearly", priority: 0.3 },
  ];
}
