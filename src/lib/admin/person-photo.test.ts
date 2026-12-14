import { describe, expect, it } from "vitest";
import { FakeFormsBackend, FakeStore, type FakePersonRow } from "@/lib/forms/backend/fake";
import { fakeRead, fakeUpload } from "@/lib/media/fake-storage";
import { FakeAdminData } from "./fake-data";
import { FAKE_ADMIN, FAKE_MEMBER } from "./fake-users";
import { PERSON_PHOTO_NOTES, personPhotoNote } from "./media-forms";
import { FieldProblem, MEDIA_MESSAGES, savePersonChoice } from "./media-flows";
import { isAdminError, type Person, type PersonInput } from "./types";

/**
 * Person photo upload (spec "PTC person photo upload", AC3 to AC8) on the fake
 * storage, which mirrors the storage policies, the people check and the PT409
 * guard (storage-contract.test.ts checks the fake against the real SQL).
 * Invented names only; generated WebP bytes.
 */

const NOW = new Date("2026-12-14T06:00:00.000Z");
const P1 = "5e000000-0000-4000-8000-000000000001";
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, ...new Array(40).fill(7)]);
const nameOf = (n: number) => `people/a1b2c3d4-000${n}.webp`;

function setup(person: Partial<FakePersonRow> = {}) {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: NOW.toISOString() }],
    people: [
      {
        id: P1,
        full_name: "Invented Officer Test",
        bio: null,
        photo_path: null,
        phone: null,
        email: null,
        consent_profile: false,
        consent_photo: false,
        consent_phone: false,
        consent_email: false,
        kind: "member",
        ...person,
      },
    ],
    officer_terms: [{ id: "5e000000-0000-4000-8000-0000000000a1", person_id: P1, role: "President", term_label: "2026-27", starts_on: null, ends_on: null, sort_order: 1 }],
  });
  const data = new FakeAdminData(store, FAKE_ADMIN.id, () => NOW);
  const doors = new FakeFormsBackend({ store, gateSecret: "x", now: () => NOW });
  async function upload(name: string, bytes: Uint8Array = WEBP, contentType = "image/webp") {
    const target = await data.createUploadUrl(name);
    const token = new URL(target.url, "http://x").searchParams.get("token")!;
    const r = fakeUpload(store, { name, token, bytes, contentType, cacheControl: "max-age=300", now: NOW });
    expect(r.status).toBe(200);
  }
  const inBucket = (bucket: string, name: string) => store.state.storage_objects.some((o) => o.bucket_id === bucket && o.name === name);
  const publicFile = (name: string) => fakeRead(store.state, { mode: "public", bucket: "public-media", name, token: null, now: NOW });
  const input = async (consent: { profile: boolean; photo: boolean }): Promise<PersonInput> => {
    const p = (await data.getPerson(P1)) as Person;
    return { fullName: p.fullName, kind: p.kind, bio: p.bio, phone: p.phone, email: p.email, consentProfile: consent.profile, consentPhoto: consent.photo, consentPhone: false, consentEmail: false };
  };
  const excomPhoto = async () => (await doors.publicExcom()).find((r) => r.person_id === P1)?.photo_path ?? null;
  return { store, data, doors, upload, inBucket, publicFile, input, excomPhoto };
}

const BOTH = { profile: true, photo: true };
const NONE = { profile: false, photo: false };

describe("AC4: a new photo with both consents on is public", () => {
  it("saves photo_path in public-media, moves the file there, and the ExCom card gets it", async () => {
    const t = setup();
    await t.upload(nameOf(1));
    expect(await savePersonChoice(t.data, P1, await t.input(BOTH), { newName: nameOf(1), remove: false })).toEqual({ id: P1, photo: "public" });
    expect((await t.data.getPerson(P1))?.photoPath).toBe(`public-media/${nameOf(1)}`);
    expect(t.inBucket("public-media", nameOf(1))).toBe(true);
    expect(t.inBucket("private-media", nameOf(1))).toBe(false);
    expect(t.publicFile(nameOf(1))).not.toBeNull();
    expect(await t.excomPhoto()).toBe(`public-media/${nameOf(1)}`);
  });

  it("ticking both consents later publishes a photo that was kept private", async () => {
    const t = setup();
    await t.upload(nameOf(1));
    await savePersonChoice(t.data, P1, await t.input(NONE), { newName: nameOf(1), remove: false });
    expect(await savePersonChoice(t.data, P1, await t.input(BOTH), { newName: null, remove: false })).toEqual({ id: P1, photo: "public" });
    expect((await t.data.getPerson(P1))?.photoPath).toBe(`public-media/${nameOf(1)}`);
    expect(t.inBucket("public-media", nameOf(1))).toBe(true);
  });

  it("repairs a publish that stopped half way (row public, file still private)", async () => {
    const t = setup({ photo_path: `public-media/${nameOf(1)}`, consent_profile: true, consent_photo: true });
    await t.upload(nameOf(1));
    expect(await savePersonChoice(t.data, P1, await t.input(BOTH), { newName: null, remove: false })).toEqual({ id: P1, photo: "public" });
    expect(t.inBucket("public-media", nameOf(1))).toBe(true);
  });
});

describe("AC5: with either consent off the file stays private (or moves back)", () => {
  for (const consent of [NONE, { profile: true, photo: false }, { profile: false, photo: true }]) {
    it(`a new photo with profile ${consent.profile ? "on" : "off"} and photo ${consent.photo ? "on" : "off"} stays in private-media and no page shows it`, async () => {
      const t = setup();
      await t.upload(nameOf(1));
      expect(await savePersonChoice(t.data, P1, await t.input(consent), { newName: nameOf(1), remove: false })).toEqual({ id: P1, photo: "private" });
      expect((await t.data.getPerson(P1))?.photoPath).toBe(`private-media/${nameOf(1)}`);
      expect(t.inBucket("private-media", nameOf(1))).toBe(true);
      expect(t.publicFile(nameOf(1))).toBeNull();
      expect(await t.excomPhoto()).toBeNull();
    });
  }

  for (const consent of [{ profile: true, photo: false }, { profile: false, photo: true }]) {
    it(`unticking ${consent.photo ? "Show this person on the website" : "Show their photo"} on a public photo moves the file back first, then saves`, async () => {
      const t = setup();
      await t.upload(nameOf(1));
      await savePersonChoice(t.data, P1, await t.input(BOTH), { newName: nameOf(1), remove: false });
      expect(await savePersonChoice(t.data, P1, await t.input(consent), { newName: null, remove: false })).toEqual({ id: P1, photo: "private" });
      expect(await t.data.getPerson(P1)).toMatchObject({ photoPath: `private-media/${nameOf(1)}`, consentProfile: consent.profile, consentPhoto: consent.photo });
      expect(t.inBucket("public-media", nameOf(1))).toBe(false);
      expect(t.inBucket("private-media", nameOf(1))).toBe(true);
      expect(t.publicFile(nameOf(1))).toBeNull();
      expect(await t.excomPhoto()).toBeNull();
      // the order: the file moved before the row changed
      const log = t.store.state.audit_log.slice(-2).map((a) => a.table_name);
      expect(log).toEqual(["storage.objects", "people"]);
    });
  }
});

describe("AC6: Replace leaves only the new file", () => {
  it("a public photo replaced by a new one: the new one is public, the old one is gone from both buckets", async () => {
    const t = setup();
    await t.upload(nameOf(1));
    await savePersonChoice(t.data, P1, await t.input(BOTH), { newName: nameOf(1), remove: false });
    await t.upload(nameOf(2));
    expect(await savePersonChoice(t.data, P1, await t.input(BOTH), { newName: nameOf(2), remove: false })).toEqual({ id: P1, photo: "public" });
    expect((await t.data.getPerson(P1))?.photoPath).toBe(`public-media/${nameOf(2)}`);
    expect(t.inBucket("public-media", nameOf(2))).toBe(true);
    for (const b of ["public-media", "private-media"]) expect(t.inBucket(b, nameOf(1))).toBe(false);
    expect(t.store.state.storage_objects).toHaveLength(1);
  });

  it("a private photo replaced while consent is off: only the new private file is left", async () => {
    const t = setup();
    await t.upload(nameOf(1));
    await savePersonChoice(t.data, P1, await t.input(NONE), { newName: nameOf(1), remove: false });
    await t.upload(nameOf(2));
    expect(await savePersonChoice(t.data, P1, await t.input(NONE), { newName: nameOf(2), remove: false })).toEqual({ id: P1, photo: "private" });
    expect((await t.data.getPerson(P1))?.photoPath).toBe(`private-media/${nameOf(2)}`);
    expect(t.store.state.storage_objects.map((o) => `${o.bucket_id}/${o.name}`)).toEqual([`private-media/${nameOf(2)}`]);
  });

  it("a public photo replaced while unticking consent: the new file stays private and the old one is gone", async () => {
    const t = setup();
    await t.upload(nameOf(1));
    await savePersonChoice(t.data, P1, await t.input(BOTH), { newName: nameOf(1), remove: false });
    await t.upload(nameOf(2));
    expect(await savePersonChoice(t.data, P1, await t.input({ profile: true, photo: false }), { newName: nameOf(2), remove: false })).toEqual({ id: P1, photo: "private" });
    expect(t.store.state.storage_objects.map((o) => `${o.bucket_id}/${o.name}`)).toEqual([`private-media/${nameOf(2)}`]);
    expect(await t.excomPhoto()).toBeNull();
  });
});

describe("AC7: Remove leaves no photo and no file", () => {
  it("removing a public photo: photo_path is null and the file is gone", async () => {
    const t = setup();
    await t.upload(nameOf(1));
    await savePersonChoice(t.data, P1, await t.input(BOTH), { newName: nameOf(1), remove: false });
    expect(await savePersonChoice(t.data, P1, await t.input(BOTH), { newName: null, remove: true })).toEqual({ id: P1, photo: "none" });
    expect((await t.data.getPerson(P1))?.photoPath).toBeNull();
    expect(t.store.state.storage_objects).toEqual([]);
    expect(await t.excomPhoto()).toBeNull();
  });

  it("removing a private photo: photo_path is null and the file is gone", async () => {
    const t = setup();
    await t.upload(nameOf(1));
    await savePersonChoice(t.data, P1, await t.input(NONE), { newName: nameOf(1), remove: false });
    expect(await savePersonChoice(t.data, P1, await t.input(NONE), { newName: null, remove: true })).toEqual({ id: P1, photo: "none" });
    expect((await t.data.getPerson(P1))?.photoPath).toBeNull();
    expect(t.store.state.storage_objects).toEqual([]);
  });
});

describe("AC3 on the server: only a server-made name of a file that arrived in private-media", () => {
  async function problem(p: Promise<unknown>): Promise<string> {
    try {
      await p;
    } catch (e) {
      if (e instanceof FieldProblem) return `${e.field}: ${e.message}`;
      throw e;
    }
    return "none";
  }

  it("a name the server did not make is refused on the photo field and nothing changes", async () => {
    const t = setup();
    for (const bad of ["photos/105/a1b2c3d4-0001.webp", "people/../secret.webp", "people/SHORT.webp", "people/a1b2c3d4-0001.png"]) {
      expect(await problem(savePersonChoice(t.data, P1, await t.input(BOTH), { newName: bad, remove: false }))).toBe(`photo: ${MEDIA_MESSAGES.notUploaded}`);
    }
    expect((await t.data.getPerson(P1))?.photoPath).toBeNull();
  });

  it("a name whose file never arrived is refused", async () => {
    const t = setup();
    expect(await problem(savePersonChoice(t.data, P1, await t.input(BOTH), { newName: nameOf(1), remove: false }))).toBe(`photo: ${MEDIA_MESSAGES.notUploaded}`);
  });

  it("a stored file that is not a picture is refused and removed", async () => {
    const t = setup();
    await t.upload(nameOf(1), new TextEncoder().encode("not a picture at all, just words"), "image/webp");
    expect(await problem(savePersonChoice(t.data, P1, await t.input(BOTH), { newName: nameOf(1), remove: false }))).toBe(`photo: ${MEDIA_MESSAGES.notPicture}`);
    expect(t.store.state.storage_objects).toEqual([]);
    expect((await t.data.getPerson(P1))?.photoPath).toBeNull();
  });

  it("a non-admin cannot ask for an upload link or change a person", async () => {
    const t = setup();
    const member = new FakeAdminData(t.store, FAKE_MEMBER.id, () => NOW);
    await expect(member.createUploadUrl(nameOf(1))).rejects.toMatchObject({ code: "not_allowed" });
    await t.upload(nameOf(1));
    const err = await savePersonChoice(member, P1, await t.input(BOTH), { newName: null, remove: false }).catch((e) => e);
    expect(isAdminError(err)).toBe(true);
    expect((await t.data.getPerson(P1))?.photoPath).toBeNull();
  });

  it("when the row cannot be saved, the new upload is not kept and the old public photo stays as it was", async () => {
    const t = setup();
    await t.upload(nameOf(1));
    await savePersonChoice(t.data, P1, await t.input(BOTH), { newName: nameOf(1), remove: false });
    await t.upload(nameOf(2));
    const bad = { ...(await t.input(BOTH)), fullName: "" }; // the database refuses an empty name
    const err = await savePersonChoice(t.data, P1, bad, { newName: nameOf(2), remove: false }).catch((e) => e);
    expect(isAdminError(err) && err.code).toBe("invalid");
    expect((await t.data.getPerson(P1))?.photoPath).toBe(`public-media/${nameOf(1)}`);
    expect(t.inBucket("public-media", nameOf(1))).toBe(true);
    expect(t.inBucket("private-media", nameOf(2))).toBe(false);
  });
});

describe("AC8: every change writes the usual audit rows (people and storage.objects), nothing else", () => {
  it("publish, replace and remove write audit rows for the person and each file", async () => {
    const t = setup();
    const tablesBefore = Object.keys(t.store.state).sort();
    await t.upload(nameOf(1));
    await savePersonChoice(t.data, P1, await t.input(BOTH), { newName: nameOf(1), remove: false });
    await t.upload(nameOf(2));
    await savePersonChoice(t.data, P1, await t.input(BOTH), { newName: nameOf(2), remove: false });
    await savePersonChoice(t.data, P1, await t.input(BOTH), { newName: null, remove: true });
    const log = t.store.state.audit_log.map((a) => `${a.table_name} ${a.action} ${a.row_id}`);
    expect(log).toEqual(expect.arrayContaining([`people update ${P1}`, `storage.objects insert private-media/${nameOf(1)}`, `storage.objects update public-media/${nameOf(1)}`]));
    expect(log.filter((l) => l.startsWith("storage.objects delete"))).toEqual(expect.arrayContaining([expect.stringContaining(nameOf(1)), expect.stringContaining(nameOf(2))]));
    expect(t.store.state.audit_log.every((a) => a.actor === FAKE_ADMIN.id)).toBe(true);
    expect(Object.keys(t.store.state).sort()).toEqual(tablesBefore);
  });
});

describe("the note under the photo and after Save", () => {
  const p = (photoPath: string | null, consentProfile: boolean, consentPhoto: boolean) => ({ photoPath, consentProfile, consentPhoto });
  it("says only admins can see a private photo, and which switch to tick", () => {
    expect(personPhotoNote(p(null, false, false))).toBeNull();
    expect(personPhotoNote(p("public-media/people/a1b2c3d4-0001.webp", true, true))).toBeNull();
    expect(personPhotoNote(p("private-media/people/a1b2c3d4-0001.webp", true, false))).toBe("Only admins can see this photo until you tick Show their photo.");
    expect(personPhotoNote(p("private-media/people/a1b2c3d4-0001.webp", false, true))).toBe(PERSON_PHOTO_NOTES.profileOff);
    expect(personPhotoNote(p("private-media/people/a1b2c3d4-0001.webp", false, false))).toBe(PERSON_PHOTO_NOTES.bothOff);
  });
});
