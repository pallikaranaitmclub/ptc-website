import type { MediaBucket } from "@/lib/admin/types";

/**
 * Storage paths as the tables hold them: "<bucket>/<file>", for example
 * "public-media/photos/105/1f0c.webp". The same rule as the database check
 * (supabase/migrations/20261202090000_core_tables.sql): a known bucket, then
 * one or more non-empty parts, no "..", no backslash, at most 500 characters.
 */
const PATH_RULE = /^(public-media|private-media)(\/[^/\\]+)+$/;

export const BUCKETS: readonly MediaBucket[] = ["public-media", "private-media"];

export function isStoredPath(path: string): boolean {
  return PATH_RULE.test(path) && !path.includes("..") && path.length <= 500;
}

/** "<bucket>/<file>" -> { bucket, name }; null for anything the database would refuse. */
export function splitPath(path: string | null | undefined): { bucket: MediaBucket; name: string } | null {
  if (!path || !isStoredPath(path)) return null;
  const i = path.indexOf("/");
  return { bucket: path.slice(0, i) as MediaBucket, name: path.slice(i + 1) };
}

export function joinPath(bucket: MediaBucket, name: string): string {
  const path = `${bucket}/${name}`;
  if (!isStoredPath(path)) throw new Error("bad_storage_path");
  return path;
}

/** The same file name in the other bucket. */
export function inBucket(path: string, bucket: MediaBucket): string {
  const p = splitPath(path);
  if (!p) throw new Error("bad_storage_path");
  return joinPath(bucket, p.name);
}

export const isPublicPath = (path: string | null | undefined) => splitPath(path)?.bucket === "public-media";

/** A file name the server makes for a new upload. Random, so an old public link never points at a new file. */
export type UploadKind = "photo" | "newsletter_pdf" | "newsletter_cover" | "person_photo";

const EXT: Record<string, string> = { "image/webp": "webp", "image/jpeg": "jpg", "application/pdf": "pdf" };

/** The content types each kind of upload may have (after the browser has re-encoded photos). */
export const UPLOAD_TYPES: Record<UploadKind, readonly string[]> = {
  photo: ["image/webp", "image/jpeg"],
  newsletter_cover: ["image/webp", "image/jpeg"],
  newsletter_pdf: ["application/pdf"],
  person_photo: ["image/webp", "image/jpeg"],
};

/**
 * Does this kind's name carry a group (the meeting or issue number)? A person
 * photo does not: it is named people/<random>, so the group sent is ignored.
 */
export const hasGroup = (kind: UploadKind) => kind !== "person_photo";

export function newUploadName(kind: UploadKind, group: number, contentType: string, random: string): string | null {
  if (!UPLOAD_TYPES[kind].includes(contentType) || !/^[a-z0-9-]{8,64}$/.test(random)) return null;
  if (hasGroup(kind) && (!Number.isInteger(group) || group < 1)) return null;
  const ext = EXT[contentType];
  if (kind === "person_photo") return `people/${random}.${ext}`;
  if (kind === "photo") return `photos/${group}/${random}.${ext}`;
  return `newsletters/${group}/${random}${kind === "newsletter_cover" ? "-cover" : ""}.${ext}`;
}

/** Is this a name the server could have made for this kind and group? (Checked again when the upload is finished.) */
export function isUploadName(kind: UploadKind, group: number, name: string): boolean {
  if (kind === "person_photo") return /^people\/[a-z0-9-]{8,64}\.(webp|jpg)$/.test(name);
  const re =
    kind === "photo"
      ? new RegExp(`^photos/${group}/[a-z0-9-]{8,64}\\.(webp|jpg)$`)
      : kind === "newsletter_cover"
        ? new RegExp(`^newsletters/${group}/[a-z0-9-]{8,64}-cover\\.(webp|jpg)$`)
        : new RegExp(`^newsletters/${group}/[a-z0-9-]{8,64}\\.pdf$`);
  return Number.isInteger(group) && group > 0 && re.test(name);
}
