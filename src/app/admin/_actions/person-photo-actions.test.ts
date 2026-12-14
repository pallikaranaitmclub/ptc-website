import { describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import type { AdminContext } from "@/lib/admin/auth";
import { FakeAdminData } from "@/lib/admin/fake-data";
import { FAKE_ADMIN, FAKE_MEMBER } from "@/lib/admin/fake-users";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { MEDIA_MESSAGES } from "@/lib/admin/media-flows";
import { parsePersonPhoto } from "@/lib/admin/media-forms";
import { FakeStore } from "@/lib/forms/backend/fake";
import { fakeUpload } from "@/lib/media/fake-storage";
import { isUploadName } from "@/lib/media/paths";

/** Person photo upload (spec "PTC person photo upload"): AC3 (prepareUpload) and the Save action (AC4, AC6, AC7) through the admin's own session. */

const ctx = vi.hoisted(() => ({ current: { state: "signed_out" } as AdminContext }));
vi.mock("@/lib/admin/auth", () => ({ getAdminContextForAction: async () => ctx.current }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import { prepareUpload } from "./media";
import { savePerson } from "./people";

const NOW = new Date("2026-12-14T06:00:00.000Z");
const P1 = "5e000000-0000-4000-8000-000000000001";
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, ...new Array(40).fill(7)]);

function setup() {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: NOW.toISOString() }],
    people: [
      {
        id: P1,
        full_name: "Invented Member Test",
        bio: null,
        photo_path: null,
        phone: null,
        email: null,
        consent_profile: false,
        consent_photo: false,
        consent_phone: false,
        consent_email: false,
        kind: "member",
      },
    ],
  });
  const data = new FakeAdminData(store, FAKE_ADMIN.id, () => NOW);
  ctx.current = { state: "admin", user: { id: FAKE_ADMIN.id, email: FAKE_ADMIN.email }, data };
  return { store, data };
}

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    const result = await p;
    return `no redirect: ${JSON.stringify(result)}`;
  } catch (e) {
    const m = /^redirect:(.*)$/.exec((e as Error).message);
    if (m) return m[1];
    throw e;
  }
}

/** What the browser does: prepareUpload, then PUT the bytes to the signed URL. */
async function browserUpload(store: FakeStore): Promise<string> {
  const prepared = await prepareUpload(IDLE, form({ kind: "person_photo", content_type: "image/webp" }));
  expect(prepared.status).toBe("ok");
  const { url, name } = prepared.upload!;
  const token = new URL(url, "http://x").searchParams.get("token")!;
  expect(fakeUpload(store, { name, token, bytes: WEBP, contentType: "image/webp", cacheControl: "max-age=300", now: NOW }).status).toBe(200);
  return name;
}

const base = { id: P1, full_name: "Invented Member Test", kind: "member" };

describe("AC3: prepareUpload for a person photo", () => {
  it("gives an admin a signed upload link in private-media with a new random people/ name (no group needed)", async () => {
    setup();
    const names = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const r = await prepareUpload(IDLE, form({ kind: "person_photo", content_type: "image/webp" }));
      expect(r.status).toBe("ok");
      expect(r.upload!.url).toContain("/upload/sign/private-media/people/");
      expect(isUploadName("person_photo", 0, r.upload!.name)).toBe(true);
      names.add(r.upload!.name);
    }
    expect(names.size).toBe(3);
  });

  it("refuses a type the browser does not re-encode to", async () => {
    setup();
    expect((await prepareUpload(IDLE, form({ kind: "person_photo", content_type: "image/png" }))).status).toBe("error");
  });

  it("refuses a non-admin and a signed-out visitor", async () => {
    const { store } = setup();
    ctx.current = { state: "not_admin", user: { id: FAKE_MEMBER.id, email: FAKE_MEMBER.email } };
    expect(await prepareUpload(IDLE, form({ kind: "person_photo", content_type: "image/webp" }))).toMatchObject({ status: "error", message: ADMIN_MESSAGES.notAdmin });
    ctx.current = { state: "signed_out" };
    expect(await prepareUpload(IDLE, form({ kind: "person_photo", content_type: "image/webp" }))).toMatchObject({ status: "error", message: ADMIN_MESSAGES.signedOut });
    // and the data layer itself refuses a member (RLS)
    const member = new FakeAdminData(store, FAKE_MEMBER.id, () => NOW);
    await expect(member.createUploadUrl("people/c0ffee00-0001.webp")).rejects.toMatchObject({ code: "not_allowed" });
  });
});

describe("savePerson with a photo", () => {
  it("reads the uploaded name and the remove switch", () => {
    expect(parsePersonPhoto(form({}))).toEqual({ newName: null, remove: false });
    expect(parsePersonPhoto(form({ photo_name: " people/c0ffee00-0001.webp ", remove_photo: "on" }))).toEqual({ newName: "people/c0ffee00-0001.webp", remove: true });
  });

  it("AC4: with both consents the photo is published and the page reloads", async () => {
    const { store, data } = setup();
    const name = await browserUpload(store);
    expect(await redirectOf(savePerson(IDLE, form({ ...base, consent_profile: "on", consent_photo: "on", photo_name: name })))).toBe(`/admin/people/${P1}?saved=1`);
    expect((await data.getPerson(P1))?.photoPath).toBe(`public-media/${name}`);
  });

  it("AC5: without consent the photo is saved privately", async () => {
    const { store, data } = setup();
    const name = await browserUpload(store);
    expect(await redirectOf(savePerson(IDLE, form({ ...base, consent_profile: "on", photo_name: name })))).toBe(`/admin/people/${P1}?saved=1`);
    expect((await data.getPerson(P1))?.photoPath).toBe(`private-media/${name}`);
  });

  it("AC6 and AC7: replace then remove", async () => {
    const { store, data } = setup();
    const first = await browserUpload(store);
    await redirectOf(savePerson(IDLE, form({ ...base, consent_profile: "on", consent_photo: "on", photo_name: first })));
    const second = await browserUpload(store);
    await redirectOf(savePerson(IDLE, form({ ...base, consent_profile: "on", consent_photo: "on", photo_name: second })));
    expect((await data.getPerson(P1))?.photoPath).toBe(`public-media/${second}`);
    expect(store.state.storage_objects.map((o) => o.name)).toEqual([second]);
    await redirectOf(savePerson(IDLE, form({ ...base, consent_profile: "on", consent_photo: "on", remove_photo: "on" })));
    expect((await data.getPerson(P1))?.photoPath).toBeNull();
    expect(store.state.storage_objects).toEqual([]);
  });

  it("a name the server did not make is shown on the photo field and nothing changes", async () => {
    const { data } = setup();
    expect(await savePerson(IDLE, form({ ...base, consent_profile: "on", consent_photo: "on", photo_name: "photos/105/c0ffee00-0001.webp" }))).toEqual({
      status: "error",
      message: ADMIN_MESSAGES.checkForm,
      fieldErrors: { photo: MEDIA_MESSAGES.notUploaded },
    });
    expect((await data.getPerson(P1))?.photoPath).toBeNull();
  });

  it("a Save that stops on a form problem or a bad id does not keep the photo the browser uploaded", async () => {
    const { store } = setup();
    const first = await browserUpload(store);
    const r = await savePerson(IDLE, form({ ...base, full_name: "", photo_name: first }));
    expect(r).toMatchObject({ status: "error", message: ADMIN_MESSAGES.checkForm });
    expect(store.state.storage_objects.map((o) => o.name)).not.toContain(first);
    const second = await browserUpload(store);
    expect(await savePerson(IDLE, form({ ...base, id: "not-a-uuid", photo_name: second }))).toMatchObject({ status: "error" });
    expect(store.state.storage_objects.map((o) => o.name)).not.toContain(second);
  });

  it("that clean-up never removes a file a person already uses, or one the server did not name", async () => {
    const { store, data } = setup();
    const name = await browserUpload(store);
    await redirectOf(savePerson(IDLE, form({ ...base, photo_name: name })));
    expect((await data.getPerson(P1))?.photoPath).toBe(`private-media/${name}`);
    await savePerson(IDLE, form({ ...base, full_name: "", photo_name: name }));
    await savePerson(IDLE, form({ ...base, full_name: "", photo_name: "photos/105/c0ffee00-0001.webp" }));
    expect(store.state.storage_objects.map((o) => o.name)).toEqual([name]);
  });

  it("a non-admin is refused before anything is read", async () => {
    setup();
    ctx.current = { state: "not_admin", user: { id: FAKE_MEMBER.id, email: FAKE_MEMBER.email } };
    expect(await savePerson(IDLE, form({ ...base, photo_name: "people/c0ffee00-0001.webp" }))).toMatchObject({ status: "error", message: ADMIN_MESSAGES.notAdmin });
  });
});
