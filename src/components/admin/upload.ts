"use client";

import { prepareUpload } from "@/app/admin/_actions/media";
import { IDLE } from "@/lib/admin/action-state";
import { FILE_MESSAGES, MEDIA_LIMITS } from "@/lib/media/files";
import type { UploadKind } from "@/lib/media/paths";

export type UploadResult = { ok: true; name: string } | { ok: false; message: string };

/**
 * Sends one file from the browser straight to storage, into private-media:
 * the server (as the signed-in admin, through RLS) makes a signed upload URL,
 * then the browser PUTs the bytes to it, as supabase-js uploadToSignedUrl
 * does (node_modules/@supabase/storage-js/src/packages/StorageFileApi.ts).
 * Large PDFs never pass through the website's own server. No session or key
 * is stored in the browser: the URL's token allows uploads to this one new,
 * random name only (until it expires; storage never replaces a file there).
 */
export async function uploadFile(blob: Blob, contentType: string, kind: UploadKind, group: number): Promise<UploadResult> {
  const fd = new FormData();
  fd.set("kind", kind);
  fd.set("group", String(group));
  fd.set("content_type", contentType);
  const prepared = await prepareUpload(IDLE, fd);
  if (prepared.status !== "ok" || !prepared.upload) return { ok: false, message: prepared.message || FILE_MESSAGES.uploadFailed };
  const headers: Record<string, string> = {
    "content-type": contentType,
    "cache-control": `max-age=${MEDIA_LIMITS.publicCacheSeconds}`,
    "x-upsert": "false",
  };
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (anonKey && /^https:/.test(prepared.upload.url)) headers.apikey = anonKey;
  try {
    const res = await fetch(prepared.upload.url, { method: "PUT", body: blob, headers });
    if (!res.ok) return { ok: false, message: FILE_MESSAGES.uploadFailed };
  } catch {
    return { ok: false, message: FILE_MESSAGES.uploadFailed };
  }
  return { ok: true, name: prepared.upload.name };
}
