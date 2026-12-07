/**
 * Cache tags and lifetime for public reads. Every getter in this folder
 * caches for at most a minute; admin saves call updateTag with the matching
 * tag (src/lib/admin/revalidate.ts) so a change shows on the next visit.
 */
export const CONTENT_TAGS = {
  settings: "content-settings",
  meetings: "content-meetings",
  guestbook: "content-guestbook",
  testimonials: "content-testimonials",
  /** Chief guests and anything else built from people (consent switches). */
  people: "content-people",
  awards: "content-awards",
  milestones: "content-milestones",
  faqs: "content-faqs",
  excom: "content-excom",
  photos: "content-photos",
  newsletters: "content-newsletters",
} as const;

export type ContentTag = (typeof CONTENT_TAGS)[keyof typeof CONTENT_TAGS];

/** At most one minute old, then refreshed; never kept longer than five minutes. */
export const PUBLIC_CACHE_LIFE = { stale: 60, revalidate: 60, expire: 300 } as const;
