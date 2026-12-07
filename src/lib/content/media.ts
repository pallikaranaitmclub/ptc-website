/**
 * Addresses of public files for the content pages. Only public-media paths
 * get an address: Supabase's public URL (getPublicUrl's address,
 * https://supabase.com/docs/reference/javascript/storage-from-getpublicurl),
 * or the fake storage in tests (src/lib/media/fake-storage.ts).
 */
import { selectBackendKind } from "@/lib/forms/config";
import { publicMediaUrl } from "@/lib/links";
import { fakePublicUrl } from "@/lib/media/fake-storage";
import { splitPath } from "@/lib/media/paths";

export function usesFakeStorage(): boolean {
  try {
    return selectBackendKind(process.env) === "fake";
  } catch {
    return false;
  }
}

/** The address of a public-media file; null for anything else (never a private file). */
export function mediaUrl(path: string | null, fake = usesFakeStorage()): string | null {
  const file = splitPath(path);
  if (!file || file.bucket !== "public-media") return null;
  return fake ? fakePublicUrl(file.name) : publicMediaUrl(path);
}
