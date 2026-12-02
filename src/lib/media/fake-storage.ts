import type { FakeState, FakeStorageObject, FakeStore } from "@/lib/forms/backend/fake";
import type { MediaBucket } from "@/lib/admin/types";
import { joinPath } from "./paths";

/**
 * The fake storage (tests and local runs only, never in production: see
 * src/lib/forms/config.ts). It mirrors Supabase Storage and the rules in
 * supabase/migrations/20261202090400_storage.sql and 20261202090700_newsletter_files.sql:
 * a file may be in public-media only while a row points at exactly that path
 * with consent (people, photos) or as a published issue (newsletters).
 * The URLs copy Supabase's shapes under /fake-media instead of /storage/v1/object
 * (https://supabase.com/docs/guides/storage/serving/downloads):
 *   public file:   /fake-media/public/public-media/<name>
 *   signed read:   /fake-media/sign/<bucket>/<name>?token=...
 *   signed upload: /fake-media/upload/sign/private-media/<name>?token=... (PUT)
 */

export const FAKE_MEDIA_PREFIX = "/fake-media";

const encodeName = (name: string) => name.split("/").map(encodeURIComponent).join("/");

export const fakePublicUrl = (name: string) => `${FAKE_MEDIA_PREFIX}/public/public-media/${encodeName(name)}`;
export const fakeSignedReadUrl = (bucket: MediaBucket, name: string, token: string) =>
  `${FAKE_MEDIA_PREFIX}/sign/${bucket}/${encodeName(name)}?token=${encodeURIComponent(token)}`;
export const fakeUploadUrl = (name: string, token: string) =>
  `${FAKE_MEDIA_PREFIX}/upload/sign/private-media/${encodeName(name)}?token=${encodeURIComponent(token)}`;

export function findObject(state: FakeState, bucket: MediaBucket, name: string): FakeStorageObject | undefined {
  return state.storage_objects.find((o) => o.bucket_id === bucket && o.name === name);
}

/** The storage insert and update policies: may a file named `name` be in public-media now? */
export function publicFileAllowed(state: FakeState, name: string): boolean {
  const path = `public-media/${name}`;
  return (
    state.people.some((p) => p.photo_path === path && p.consent_profile && p.consent_photo) ||
    state.photos.some((ph) => ph.storage_path === path && ph.consent_confirmed) ||
    state.newsletters.some((n) => n.published && (n.pdf_path === path || n.cover_path === path))
  );
}

/** Is the public-media file this path names still there? (what the PT409 guards check) */
export function publicFileExists(state: FakeState, path: string | null): boolean {
  return !!path && path.startsWith("public-media/") && !!findObject(state, "public-media", path.slice("public-media/".length));
}

export type FakeUploadResult = { status: 200 | 400 | 403 | 409; message: string };

/**
 * PUT to a signed upload URL. As Supabase: the token alone allows it (the
 * insert policy was checked when the link was made), it can be used again
 * and again until it expires (so a name that is free again, after a move or
 * a delete, can be uploaded to again), and an existing file is not replaced.
 */
export function fakeUpload(
  store: FakeStore,
  args: { name: string; token: string; bytes: Uint8Array; contentType: string | null; cacheControl: string | null; now: Date },
): FakeUploadResult {
  const s = store.state;
  const t = s.storage_tokens.find((x) => x.token === args.token && x.kind === "upload");
  if (!t || t.name !== args.name || Date.parse(t.expires_at) < args.now.getTime()) return { status: 403, message: "invalid_signature" };
  if (findObject(s, t.bucket_id, t.name)) return { status: 409, message: "already_exists" };
  if (args.bytes.length === 0) return { status: 400, message: "empty" };
  joinPath(t.bucket_id, t.name);
  s.storage_objects.push({
    bucket_id: t.bucket_id,
    name: t.name,
    content_type: args.contentType,
    size: args.bytes.length,
    data: Buffer.from(args.bytes).toString("base64"),
    cache_control: args.cacheControl,
    created_at: args.now.toISOString(),
  });
  s.audit_log.push({
    actor: t.actor,
    table_name: "storage.objects",
    row_id: `${t.bucket_id}/${t.name}`,
    action: "insert",
    changed_columns: ["bucket_id", "name"],
    at: args.now.toISOString(),
  });
  store.persist();
  return { status: 200, message: "ok" };
}

/** GET a file: public-media by its public URL; any bucket with a signed read token that has not expired. */
export function fakeRead(
  state: FakeState,
  args: { mode: "public" | "sign"; bucket: string; name: string; token: string | null; now: Date },
): FakeStorageObject | null {
  if (args.bucket !== "public-media" && args.bucket !== "private-media") return null;
  if (args.mode === "public") return args.bucket === "public-media" ? (findObject(state, "public-media", args.name) ?? null) : null;
  const t = state.storage_tokens.find((x) => x.token === args.token && x.kind === "read");
  if (!t || t.bucket_id !== args.bucket || t.name !== args.name || Date.parse(t.expires_at) < args.now.getTime()) return null;
  return findObject(state, args.bucket, args.name) ?? null;
}
