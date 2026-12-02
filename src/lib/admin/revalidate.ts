import "server-only";
import { revalidatePath, updateTag } from "next/cache";
import { CONTENT_TAGS, type ContentTag } from "@/lib/content/cache";

/**
 * After an admin save: expire the cached public reads with these tags
 * (updateTag: the next visit waits for fresh data,
 * node_modules/next/dist/docs/01-app/03-api-reference/04-functions/updateTag.md)
 * and the public pages that show them (revalidatePath), so the change is on
 * the website at once and never more than a minute late.
 */
const PAGES_BY_TAG: Record<ContentTag, string[]> = {
  [CONTENT_TAGS.settings]: ["/", "/visit", "/contact", "/privacy", "/100", "/guestbook"],
  [CONTENT_TAGS.meetings]: ["/", "/100"],
  [CONTENT_TAGS.guestbook]: ["/guestbook", "/100"],
  [CONTENT_TAGS.testimonials]: ["/"],
  [CONTENT_TAGS.people]: ["/", "/100"],
};

export function refreshPublic(...tags: ContentTag[]): void {
  const paths = new Set<string>();
  for (const tag of tags) {
    updateTag(tag);
    for (const p of PAGES_BY_TAG[tag]) paths.add(p);
  }
  if (tags.includes(CONTENT_TAGS.settings)) {
    // The footer on every page shows settings.
    revalidatePath("/", "layout");
    return;
  }
  for (const p of paths) revalidatePath(p);
}
