import { cacheLife, cacheTag } from "next/cache";
import { getSiteSettings } from "@/lib/content";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "@/lib/content/cache";
import { getFaqs } from "@/lib/content/club";
import { llmsText } from "@/lib/llms";
import { siteUrl } from "@/lib/site";

async function body(): Promise<string> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.settings, CONTENT_TAGS.faqs);
  const [settings, faqs] = await Promise.all([getSiteSettings(), getFaqs()]);
  return llmsText(settings, faqs, siteUrl());
}

/** /llms.txt: the club in plain Markdown for answer engines (src/lib/llms.ts). */
export async function GET(): Promise<Response> {
  return new Response(await body(), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
