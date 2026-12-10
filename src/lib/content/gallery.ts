/**
 * The photo gallery and the newsletter archive. Photos come only from
 * public_photos() (consent confirmed, published, file in public-media, of a
 * published meeting); issues only from public_newsletters() (published, files
 * in public-media). Images are served from Supabase public-media
 * (getPublicUrl's address, https://supabase.com/docs/reference/javascript/storage-from-getpublicurl),
 * or from the fake storage in tests (src/lib/media/fake-storage.ts).
 */
import { cacheLife, cacheTag } from "next/cache";
import type { NewsletterDoorRow, PhotoDoorRow, PhotoKind } from "@/lib/forms/backend/types";
import { getFormsRuntime } from "@/lib/forms/runtime";
import { findObject } from "@/lib/media/fake-storage";
import { splitPath } from "@/lib/media/paths";
import { parseIsoUtc } from "@/lib/datetime";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "./cache";
import { getMeetings } from "./index";
import { mediaUrl, usesFakeStorage } from "./media";
import { readDoor } from "./read";
import type { Meeting } from "./types";

export { mediaUrl } from "./media";

export type GalleryPhoto = { id: string; src: string; alt: string; caption: string | null; kind: PhotoKind };

/** The album's groups, in the order pages show them. */
export const PHOTO_GROUPS: readonly { kind: PhotoKind; title: string }[] = [
  { kind: "poster", title: "Poster" },
  { kind: "group", title: "Group photos" },
  { kind: "winner", title: "Winners" },
  { kind: "moment", title: "Moments" },
];

export type PhotoGroup = { kind: PhotoKind; title: string; photos: GalleryPhoto[] };

/** An album grouped by kind (Poster, Group photos, Winners, Moments), order kept inside each group, empty groups left out. */
export function groupByKind(photos: readonly GalleryPhoto[]): PhotoGroup[] {
  return PHOTO_GROUPS.map((g) => ({ ...g, photos: photos.filter((p) => p.kind === g.kind) })).filter((g) => g.photos.length > 0);
}

/** A photo with its number in the album viewer (/gallery/<n>#photo-<viewerIndex>). */
export type NumberedPhoto = GalleryPhoto & { viewerIndex: number };

export type RecapPhotos = { poster: NumberedPhoto | null; groups: NumberedPhoto[]; winners: NumberedPhoto[]; moments: NumberedPhoto[] };

/** A meeting's photos for its recap page, numbered the way the album viewer numbers them. */
export function recapPhotos(photos: readonly GalleryPhoto[]): RecapPhotos {
  const numbered = groupByKind(photos)
    .flatMap((g) => g.photos)
    .map((p, i) => ({ ...p, viewerIndex: i + 1 }));
  const of = (kind: PhotoKind) => numbered.filter((p) => p.kind === kind);
  return { poster: of("poster")[0] ?? null, groups: of("group"), winners: of("winner"), moments: of("moment") };
}

export type GalleryAlbum = {
  number: number;
  startsAt: string;
  theme: string | null;
  count: number;
  cover: GalleryPhoto;
};

export type Album = { meeting: Meeting; photos: GalleryPhoto[] };

export type NewsletterIssue = {
  id: string;
  issueNumber: number;
  title: string;
  /** YYYY-MM-DD */
  publishedOn: string | null;
  pdfUrl: string;
  coverUrl: string | null;
  /** Bytes, when known. */
  pdfSize: number | null;
};

/** A door row as a photo the page can show. Every photo has alt text: its own, or a plain description. */
export function photoFromDoor(row: PhotoDoorRow, fake?: boolean): GalleryPhoto | null {
  const src = mediaUrl(row.storage_path, fake);
  if (!src) return null;
  const alt =
    row.alt_text?.trim() ||
    (row.meeting_number !== null ? `Photo from Meeting #${row.meeting_number} of Pallikaranai Toastmasters Club` : "Photo from a Pallikaranai Toastmasters Club meeting");
  return { id: row.id, src, alt, caption: row.caption?.trim() || null, kind: row.kind ?? "moment" };
}

/** Albums by meeting, newest meeting first. Photos of no meeting or an unpublished one are left out. */
export function albumsFrom(rows: readonly PhotoDoorRow[], meetings: readonly Meeting[], fake?: boolean): GalleryAlbum[] {
  const byNumber = new Map<number, GalleryPhoto[]>();
  for (const row of rows) {
    if (row.meeting_number === null) continue;
    const photo = photoFromDoor(row, fake);
    if (!photo) continue;
    byNumber.set(row.meeting_number, [...(byNumber.get(row.meeting_number) ?? []), photo]);
  }
  return meetings
    .filter((m) => byNumber.has(m.number))
    .sort((a, b) => parseIsoUtc(b.startsAt).getTime() - parseIsoUtc(a.startsAt).getTime())
    .map((m) => {
      const photos = byNumber.get(m.number)!;
      const cover = photos.find((p) => p.kind === "group") ?? groupByKind(photos)[0].photos[0];
      return { number: m.number, startsAt: m.startsAt, theme: m.theme, count: photos.length, cover };
    });
}

/** Photos of no meeting (the 2024 open houses before the charter), in their sort order. */
export function beforeCharterFrom(rows: readonly PhotoDoorRow[], fake?: boolean): GalleryPhoto[] {
  return rows.filter((r) => r.meeting_number === null).flatMap((r) => photoFromDoor(r, fake) ?? []);
}

export async function getBeforeCharterPhotos(): Promise<GalleryPhoto[]> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.photos);
  const rows = (await readDoor("photos", (r) => r.publicPhotos(null))) ?? [];
  return beforeCharterFrom(rows);
}

export async function getGalleryAlbums(): Promise<GalleryAlbum[]> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.photos, CONTENT_TAGS.meetings);
  const [rows, meetings] = await Promise.all([readDoor("photos", (r) => r.publicPhotos(null)), getMeetings()]);
  return albumsFrom(rows ?? [], meetings);
}

/** One published meeting's public photos; null when the number is not a published meeting. */
export async function getAlbum(number: number): Promise<Album | null> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.photos, CONTENT_TAGS.meetings);
  const meeting = (await getMeetings()).find((m) => m.number === number);
  if (!meeting) return null;
  const rows = (await readDoor("photos", (r) => r.publicPhotos(number))) ?? [];
  return { meeting, photos: rows.flatMap((r) => photoFromDoor(r) ?? []) };
}

/** The size of a public file: from the fake store in tests, else a HEAD request (short timeout). null when unknown. */
async function publicFileSize(path: string, url: string, fake: boolean): Promise<number | null> {
  try {
    if (fake) {
      const runtime = getFormsRuntime();
      const store = runtime.ok ? (runtime.backend as { fakeStore?: { state: Parameters<typeof findObject>[0] } }).fakeStore : undefined;
      const file = splitPath(path);
      return (store && file && findObject(store.state, file.bucket, file.name)?.size) || null;
    }
    const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(3000) });
    const n = Number(res.headers.get("content-length"));
    return res.ok && Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function issueFromDoor(row: NewsletterDoorRow, fake?: boolean): Omit<NewsletterIssue, "pdfSize"> | null {
  const pdfUrl = mediaUrl(row.pdf_path, fake);
  if (!pdfUrl) return null;
  return { id: row.id, issueNumber: row.issue_number, title: row.title, publishedOn: row.published_on, pdfUrl, coverUrl: mediaUrl(row.cover_path, fake) };
}

/** Published issues, newest first. An issue whose PDF is not public is left out. */
export async function getNewsletters(): Promise<NewsletterIssue[]> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.newsletters);
  const fake = usesFakeStorage();
  const rows = (await readDoor("newsletters", (r) => r.publicNewsletters())) ?? [];
  return Promise.all(
    rows.flatMap((r) => {
      const issue = issueFromDoor(r, fake);
      return issue ? [publicFileSize(r.pdf_path!, issue.pdfUrl, fake).then((pdfSize) => ({ ...issue, pdfSize }))] : [];
    }),
  );
}

/** "2026-11-01" -> "November 2026". */
export function monthYear(ymd: string | null): string | null {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  return new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${ymd}T00:00:00Z`));
}
