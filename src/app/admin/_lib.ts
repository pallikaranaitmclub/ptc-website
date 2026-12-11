import "server-only";
import { redirect } from "next/navigation";
import { getAdminContext } from "@/lib/admin/auth";
import type { AdminData, AdminMeetingRole, AdminPhoto, T360Meeting, T360SyncSummary } from "@/lib/admin/types";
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

/**
 * The role board reads for an admin screen. A failure here never breaks the
 * screen around it: each part is null when it could not be read.
 */
export async function readT360(data: AdminData): Promise<{ meetings: T360Meeting[] | null; summary: T360SyncSummary | null }> {
  const [meetings, summary] = await Promise.all([
    data.listT360Meetings().catch(() => null),
    data.t360SyncSummary().catch(() => null),
  ]);
  return { meetings, summary };
}

/** The roles of these T360 meetings, or null when they could not be read. */
export function readT360Roles(data: AdminData, t360MeetingIds: string[]): Promise<AdminMeetingRole[] | null> {
  return data.listMeetingRoles(t360MeetingIds).catch(() => null);
}
