import { describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import type { AdminContext } from "@/lib/admin/auth";
import { FakeAdminData } from "@/lib/admin/fake-data";
import { FAKE_ADMIN } from "@/lib/admin/fake-users";
import { FakeStore } from "@/lib/forms/backend/fake";
import { CONSENT_TEXT, parsePhotoForm, parsePhotoKind } from "@/lib/admin/media-forms";
import { pagesFor } from "@/lib/admin/revalidate";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { isUploadName } from "@/lib/media/paths";

/**
 * An upload link can be used again until it expires (Supabase), so the server
 * gives every upload a fresh random name: a name freed by a move or a delete
 * is never handed out again.
 */

const ctx = vi.hoisted(() => ({ current: { state: "signed_out" } as AdminContext }));
vi.mock("@/lib/admin/auth", () => ({ getAdminContextForAction: async () => ctx.current }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import { addPhotos, prepareUpload, savePhoto } from "./media";

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

describe("prepareUpload", () => {
  it("gives every upload a new random name, even for the same kind and issue", async () => {
    const store = new FakeStore(null, { admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }] });
    const data = new FakeAdminData(store, FAKE_ADMIN.id);
    ctx.current = { state: "admin", user: { id: FAKE_ADMIN.id, email: FAKE_ADMIN.email }, data };
    const names: string[] = [];
    for (let i = 0; i < 5; i++) {
      const result = await prepareUpload(IDLE, form({ kind: "newsletter_pdf", group: "7", content_type: "application/pdf" }));
      expect(result.status).toBe("ok");
      const name = (result as { upload?: { name: string } }).upload!.name;
      expect(isUploadName("newsletter_pdf", 7, name)).toBe(true);
      names.push(name);
    }
    expect(new Set(names).size).toBe(5);
  });
});

describe("photo kinds on the gallery and meeting screens", () => {
  const ID = "00000000-0000-4000-8000-000000000001";
  /** Admin context whose data must not be touched. */
  function adminWithTrap() {
    const data = new Proxy({}, { get: (_t, name) => () => Promise.reject(new Error(`data.${String(name)} must not be called`)) });
    ctx.current = { state: "admin", user: { id: FAKE_ADMIN.id, email: FAKE_ADMIN.email }, data } as unknown as AdminContext;
  }

  it("reads the kind of a new upload: poster, group, winner or moment (moment when not given)", () => {
    for (const kind of ["poster", "group", "winner", "moment"]) expect(parsePhotoKind(form({ photo_kind: kind }))).toBe(kind);
    expect(parsePhotoKind(form({}))).toBe("moment");
    expect(parsePhotoKind(form({ photo_kind: "banner" }))).toBeNull();
  });

  it("reads the kind on a photo's form; leaving it out keeps the photo's kind", () => {
    const base = { id: ID, alt_text: "Members", consent: "on", published: "on" };
    expect(parsePhotoForm(form({ ...base, photo_kind: "winner" }))).toMatchObject({ ok: true, value: { choice: { kind: "winner" } } });
    expect(parsePhotoForm(form(base))).toMatchObject({ ok: true, value: { choice: { kind: undefined } } });
    expect(parsePhotoForm(form({ ...base, photo_kind: "banner" }))).toEqual({ ok: false, fieldErrors: { photo_kind: "Choose what kind of photo this is." } });
  });

  it("refuses an unknown kind before touching any data", async () => {
    adminWithTrap();
    expect(await addPhotos(IDLE, form({ meeting_id: ID, name: "photos/105/a1b2c3d4-0001.webp", photo_kind: "banner" }))).toMatchObject({
      status: "error",
      message: "Choose what kind of photos these are.",
    });
    expect(await savePhoto(IDLE, form({ id: ID, alt_text: "Members", photo_kind: "banner" }))).toMatchObject({
      status: "error",
      fieldErrors: { photo_kind: "Choose what kind of photo this is." },
    });
  });

  it("the consent wording is the same for every kind", () => {
    expect(CONSENT_TEXT).toBe("Everyone shown agreed to be on the website, and no children are shown");
  });

  it("a photo save refreshes the pages that show posters and photos (home, meetings, recaps, albums)", () => {
    expect(pagesFor(CONTENT_TAGS.photos)).toEqual(expect.arrayContaining(["/", "/meetings", "/meetings/[number]", "/gallery", "/gallery/[number]"]));
  });
});
