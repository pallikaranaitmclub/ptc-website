import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { FakeStore, type FakePersonRow } from "@/lib/forms/backend/fake";
import { FakeMemberData } from "./fake-data";
import { SupabaseMemberData, toMemberError } from "./supabase-data";
import { isMemberError, type MemberProfileInput } from "./types";

/**
 * The member's own profile (A5, A6): the fake store and the real functions
 * (member_my_profile, member_update_profile) give the same answers. Invented
 * people and example.com addresses only.
 */

const NOW = new Date("2026-12-14T06:00:00.000Z");
const LOGIN_A = "ad000000-0000-4000-8000-0000000000a1";
const LOGIN_B = "ad000000-0000-4000-8000-0000000000b1";
const LOGIN_NONE = "ad000000-0000-4000-8000-0000000000c1";

const person = (over: Partial<FakePersonRow> & { id: string; auth_user_id?: string | null }): FakePersonRow => ({
  full_name: "Nila Membertest",
  bio: "Old bio",
  photo_path: null,
  phone: "+91 90000 00051",
  email: "nila.membertest@example.com",
  consent_profile: false,
  consent_photo: false,
  consent_phone: false,
  consent_email: false,
  kind: "member",
  ...over,
});

const A = person({ id: "5e000000-0000-4000-8000-00000000000a", auth_user_id: LOGIN_A });
const B = person({ id: "5e000000-0000-4000-8000-00000000000b", full_name: "Other Membertest", auth_user_id: LOGIN_B, bio: "B bio" });
const PHOTO = person({
  id: "5e000000-0000-4000-8000-00000000000c",
  full_name: "Photo Membertest",
  auth_user_id: LOGIN_NONE,
  photo_path: "public-media/people/photo-membertest.png",
  consent_profile: true,
  consent_photo: true,
});

const input = (over: Partial<MemberProfileInput> = {}): MemberProfileInput => ({
  bio: "A new bio",
  consentProfile: true,
  consentPhoto: false,
  consentPhone: true,
  consentEmail: false,
  ...over,
});

function fakeStore(withFile = false) {
  return new FakeStore(null, {
    people: [A, B, PHOTO],
    storage_objects: withFile
      ? [{ bucket_id: "public-media", name: "people/photo-membertest.png", content_type: "image/png", size: 1, data: "", cache_control: "max-age=300", created_at: NOW.toISOString() }]
      : [],
  });
}

const errorOf = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (isMemberError(e) ? e.code : String(e)));

describe("FakeMemberData: a member reads and changes only their own row", () => {
  it("a login with no linked person has no profile and cannot save", async () => {
    const store = fakeStore();
    const data = new FakeMemberData(store, "ad000000-0000-4000-8000-0000000000ff", () => NOW);
    expect(await data.myProfile()).toBeNull();
    expect(await errorOf(data.updateMyProfile(input()))).toBe("not_linked");
    expect(store.state.audit_log).toHaveLength(0);
  });

  it("reads the member's own row, never another's, with has_photo instead of the path", async () => {
    const data = new FakeMemberData(fakeStore(), LOGIN_A, () => NOW);
    expect(await data.myProfile()).toEqual({
      id: A.id,
      fullName: "Nila Membertest",
      bio: "Old bio",
      phone: "+91 90000 00051",
      email: "nila.membertest@example.com",
      consentProfile: false,
      consentPhoto: false,
      consentPhone: false,
      consentEmail: false,
      hasPhoto: false,
    });
  });

  it("saves only the bio and the four switches on the member's own row, and audits the change", async () => {
    const store = fakeStore();
    const before = structuredClone(store.state.people);
    const data = new FakeMemberData(store, LOGIN_A, () => NOW);
    await data.updateMyProfile(input({ bio: "  A new bio  " }));
    const a = store.state.people.find((p) => p.id === A.id)!;
    expect(a).toEqual({ ...before[0], bio: "A new bio", consent_profile: true, consent_phone: true });
    expect(store.state.people[1]).toEqual(before[1]);
    expect(store.state.people[2]).toEqual(before[2]);
    expect(store.state.audit_log).toEqual([
      { actor: LOGIN_A, table_name: "people", row_id: A.id, action: "update", changed_columns: ["bio", "consent_profile", "consent_phone"], at: NOW.toISOString() },
    ]);
    // the same values again: nothing changes, no audit row
    await data.updateMyProfile(input({ bio: "A new bio" }));
    expect(store.state.audit_log).toHaveLength(1);
  });

  it("a blank bio is saved as none; over 2000 characters is refused", async () => {
    const store = fakeStore();
    const data = new FakeMemberData(store, LOGIN_A, () => NOW);
    await data.updateMyProfile(input({ bio: " \n " }));
    expect(store.state.people[0].bio).toBeNull();
    expect(await errorOf(data.updateMyProfile(input({ bio: "x".repeat(2001) })))).toBe("invalid");
    await data.updateMyProfile(input({ bio: "é".repeat(2000) }));
    expect([...(store.state.people[0].bio ?? "")].length).toBe(2000);
  });

  it("photo or profile consent cannot go off while the photo is in public-media (as for an admin)", async () => {
    for (const off of [
      { consentProfile: true, consentPhoto: false },
      { consentProfile: false, consentPhoto: true },
    ]) {
      const store = fakeStore(true);
      const data = new FakeMemberData(store, LOGIN_NONE, () => NOW);
      expect(await errorOf(data.updateMyProfile(input(off)))).toBe("public_photo");
      expect(store.state.people[2]).toEqual(PHOTO);
      expect(store.state.audit_log).toHaveLength(0);
    }
    // the table check holds even without the file: a public-media path needs photo consent
    const store = fakeStore(false);
    const data = new FakeMemberData(store, LOGIN_NONE, () => NOW);
    expect(await errorOf(data.updateMyProfile(input({ consentPhoto: false })))).toBe("public_photo");
    // other changes still work
    await data.updateMyProfile(input({ consentPhoto: true, bio: "Still here" }));
    expect(store.state.people[2].bio).toBe("Still here");
  });
});

describe("SupabaseMemberData: only the two member functions, never the table", () => {
  function stubDb(reply: (fn: string) => { data: unknown; error: { code?: string; message?: string; details?: string } | null }) {
    const calls: { fn: string; args: unknown }[] = [];
    const db = {
      rpc: async (fn: string, args?: unknown) => {
        calls.push({ fn, args });
        return reply(fn);
      },
      from: () => {
        throw new Error("members have no table rights");
      },
    };
    return { calls, data: new SupabaseMemberData(db as unknown as SupabaseClient) };
  }

  it("reads the profile through member_my_profile", async () => {
    const row = {
      id: A.id,
      full_name: "Nila Membertest",
      bio: null,
      phone: null,
      email: "nila.membertest@example.com",
      consent_profile: true,
      consent_photo: false,
      consent_phone: false,
      consent_email: true,
      has_photo: true,
    };
    const { calls, data } = stubDb(() => ({ data: [row], error: null }));
    expect(await data.myProfile()).toEqual({
      id: A.id,
      fullName: "Nila Membertest",
      bio: null,
      phone: null,
      email: "nila.membertest@example.com",
      consentProfile: true,
      consentPhoto: false,
      consentPhone: false,
      consentEmail: true,
      hasPhoto: true,
    });
    expect(calls).toEqual([{ fn: "member_my_profile", args: undefined }]);
  });

  it("no rows means the login is not linked", async () => {
    const { data } = stubDb(() => ({ data: [], error: null }));
    expect(await data.myProfile()).toBeNull();
  });

  it("saves through member_update_profile with exactly the five values", async () => {
    const { calls, data } = stubDb(() => ({ data: null, error: null }));
    await data.updateMyProfile(input({ bio: null }));
    expect(calls).toEqual([
      { fn: "member_update_profile", args: { p_bio: null, p_consent_profile: true, p_consent_photo: false, p_consent_phone: true, p_consent_email: false } },
    ]);
  });

  it.each([
    [{ code: "PT404", message: "no_linked_person" }, "not_linked"],
    [{ code: "PT409", message: "move_or_delete_public_file_first" }, "public_photo"],
    [{ code: "23514", message: 'new row for relation "people" violates check constraint "people_public_photo_needs_consent"' }, "public_photo"],
    [{ code: "PT400", message: "bio_too_long" }, "invalid"],
    [{ code: "23514", message: "violates check constraint people_bio_check" }, "invalid"],
    [{ code: "42501", message: "permission denied for function member_update_profile" }, "signed_out"],
    [{ code: "PGRST301", message: "JWT expired" }, "signed_out"],
    [{ message: "TimeoutError: The operation was aborted" }, "unavailable"],
    [{ code: "XX000", message: "boom" }, "unavailable"],
  ])("%o -> %s", (error, code) => {
    expect(toMemberError(error).code).toBe(code);
  });

  it("a refused save is thrown as a MemberError", async () => {
    const { data } = stubDb(() => ({ data: null, error: { code: "PT409", message: "move_or_delete_public_file_first" } }));
    expect(await errorOf(data.updateMyProfile(input()))).toBe("public_photo");
  });
});
