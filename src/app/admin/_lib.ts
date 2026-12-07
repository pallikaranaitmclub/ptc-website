import "server-only";
import { redirect } from "next/navigation";
import { getAdminContext } from "@/lib/admin/auth";
import type { AdminData, AdminPhoto } from "@/lib/admin/types";
import { MEDIA_LIMITS } from "@/lib/media/files";
import { splitPath } from "@/lib/media/paths";

/**
 * Every admin page calls this itself (the layout also checks): signed out goes
 * to the login page, anyone who is not an admin gets null and the page
 * renders nothing, so no admin data is read or sent.
 */
export async function adminPageData(): Promise<{ data: AdminData; userId: string; email: string | null } | null> {
  const ctx = await getAdminContext();
  if (ctx.state === "signed_out") redirect("/admin/login");
  if (ctx.state !== "admin") return null;
  return { data: ctx.data, userId: ctx.user.id, email: ctx.user.email };
}

export function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Admin previews of photos: short-lived signed links (any bucket), made for this page view only. */
export function photoPreviews(data: AdminData, photos: AdminPhoto[]): Promise<(string | null)[]> {
  return Promise.all(
    photos.map((p) => {
      const f = splitPath(p.storagePath);
      return f ? data.signedFileUrl(f.bucket, f.name, MEDIA_LIMITS.previewSeconds) : null;
    }),
  );
}
