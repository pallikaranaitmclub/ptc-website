import "server-only";
import { revalidatePath, updateTag } from "next/cache";
import { CONTENT_TAGS, type ContentTag } from "@/lib/content/cache";
import { BEFORE_CHARTER_PATH } from "@/lib/content/album-paths";

/**
 * After an admin save: expire the cached public reads with these tags
 * (updateTag: the next visit waits for fresh data,
 * node_modules/next/dist/docs/01-app/03-api-reference/04-functions/updateTag.md)
 * and the public pages that show them (revalidatePath), so the change is on
 * the website at once and never more than a minute late.
 */
const RECAPS = "/meetings/[number]";
const ALBUMS = "/gallery/[number]";
const AGENDAS = "/meetings/[number]/agenda";

const PAGES_BY_TAG: Record<ContentTag, string[]> = {
  [CONTENT_TAGS.settings]: ["/", "/visit", "/contact", "/privacy", "/100", "/guestbook"],
  [CONTENT_TAGS.meetings]: ["/", "/100", "/meetings", RECAPS, AGENDAS, "/journey", "/wall-of-fame", "/gallery", ALBUMS],
  [CONTENT_TAGS.guestbook]: ["/guestbook", "/100"],
  [CONTENT_TAGS.testimonials]: ["/", "/testimonials"],
  [CONTENT_TAGS.people]: ["/", "/100", "/wall-of-fame", "/testimonials", "/excom", RECAPS, AGENDAS],
  [CONTENT_TAGS.awards]: ["/wall-of-fame", RECAPS],
  [CONTENT_TAGS.milestones]: ["/journey"],
  [CONTENT_TAGS.faqs]: ["/new-to-toastmasters"],
  // The President's photo in "A message from our President" comes from the newest term (home and /excom).
  [CONTENT_TAGS.excom]: ["/", "/excom"],
  // A meeting's poster shows on the home card and the /meetings cards too.
  [CONTENT_TAGS.photos]: ["/", "/meetings", "/gallery", ALBUMS, RECAPS, BEFORE_CHARTER_PATH],
  [CONTENT_TAGS.newsletters]: ["/", "/newsletter"],
};

/** The public pages a save of these tags changes (for tests and for refreshPublic). */
export function pagesFor(...tags: ContentTag[]): string[] {
  return [...new Set(tags.flatMap((t) => PAGES_BY_TAG[t]))];
}

export function refreshPublic(...tags: ContentTag[]): void {
  for (const tag of tags) updateTag(tag);
  if (tags.includes(CONTENT_TAGS.settings)) {
    // The footer on every page shows settings.
    revalidatePath("/", "layout");
    return;
  }
  // A dynamic route pattern refreshes every page of that route
  // (node_modules/next/dist/docs/01-app/03-api-reference/04-functions/revalidatePath.md).
  for (const p of pagesFor(...tags)) {
    if (p.includes("[")) revalidatePath(p, "page");
    else revalidatePath(p);
  }
}
