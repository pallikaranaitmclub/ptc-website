/**
 * Club resources: links members use to prepare for a speech, a role or a
 * contest (public.club_resources, supabase/migrations/20261226100000_club_resources.sql).
 * Links only: Toastmasters material is never re-hosted.
 */

/** In the order the page shows them. The values match the table's check. */
export const RESOURCE_CATEGORIES = [
  { value: "speeches", label: "Speeches and Pathways" },
  { value: "meeting_roles", label: "Meeting roles" },
  { value: "evaluation", label: "Evaluating a speech" },
  { value: "speaking_skills", label: "Speaking skills and inspiration" },
  { value: "contests", label: "Speech contests" },
  { value: "other", label: "Other" },
] as const;

export type ResourceCategory = (typeof RESOURCE_CATEGORIES)[number]["value"];

/** One shown resource, as member_club_resources() gives it. */
export type ClubResource = { id: string; category: ResourceCategory; title: string; url: string; note: string | null };

/** public.club_resources, for admins. */
export type AdminResource = ClubResource & { sortOrder: number; published: boolean };

export type ResourceInput = { category: ResourceCategory; title: string; url: string; note: string | null; published: boolean };

export const RESOURCE_TITLE_MAX = 150;
export const RESOURCE_URL_MAX = 1000;
export const RESOURCE_NOTE_MAX = 300;

export function isResourceCategory(value: string): value is ResourceCategory {
  return RESOURCE_CATEGORIES.some((c) => c.value === value);
}

/** The link as it is saved, or null when it is not a plain https address. */
export function cleanResourceUrl(value: string): string | null {
  const text = value.trim();
  if (!/^https:\/\//i.test(text)) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.username || url.password || !url.hostname.includes(".")) return null;
  return url.href.length <= RESOURCE_URL_MAX ? url.href : null;
}

const host = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/** What opens and from where, for the line under the title: "Video, youtube.com". */
export function resourceKind(url: string): string {
  const h = host(url);
  if (h === "youtu.be" || h === "youtube.com" || h.endsWith(".youtube.com")) return "Video, YouTube";
  return `${/\.pdf$/i.test(new URL(url).pathname) ? "PDF" : "Web page"}, ${h}`;
}

/** The groups that have something in them, in page order; each keeps the order it was given. */
export function groupResources<T extends { category: ResourceCategory }>(items: readonly T[]): { value: ResourceCategory; label: string; items: T[] }[] {
  return RESOURCE_CATEGORIES.map((c) => ({ ...c, items: items.filter((i) => i.category === c.value) })).filter((g) => g.items.length > 0);
}
