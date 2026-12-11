import { describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import type { AdminContext } from "@/lib/admin/auth";
import { FakeAdminData } from "@/lib/admin/fake-data";
import { FAKE_ADMIN } from "@/lib/admin/fake-users";
import { ADMIN_MESSAGES, T360_NAME_TAKEN } from "@/lib/admin/messages";
import { FakeStore } from "@/lib/forms/backend/fake";

/** AC9: an admin sets "Name in T360" on a person; a name another person has is explained on the field. */

const ctx = vi.hoisted(() => ({ current: { state: "signed_out" } as AdminContext }));
vi.mock("@/lib/admin/auth", () => ({ getAdminContextForAction: async () => ctx.current }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import * as people from "./people";

const P1 = "7360a000-0000-4000-8000-000000000001";
const P2 = "7360a000-0000-4000-8000-000000000002";
const row = (id: string, full_name: string) => ({
  id,
  full_name,
  bio: null,
  photo_path: null,
  phone: null,
  email: null,
  consent_profile: false,
  consent_photo: false,
  consent_phone: false,
  consent_email: false,
  kind: "member" as const,
});

function setup() {
  const store = new FakeStore(null, {
    admin_users: [{ user_id: FAKE_ADMIN.id, added_by: null, created_at: "2026-12-01T00:00:00.000Z" }],
    people: [row(P1, "First Member Test"), row(P2, "Second Member Test")],
  });
  const data = new FakeAdminData(store, FAKE_ADMIN.id, () => new Date("2026-12-11T05:30:00.000Z"));
  ctx.current = { state: "admin", user: { id: FAKE_ADMIN.id, email: FAKE_ADMIN.email }, data };
  return { data };
}

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const m = /^redirect:(.*)$/.exec((e as Error).message);
    if (m) return m[1];
    throw e;
  }
  return "no redirect";
}

describe("savePerson with a Name in T360 (AC9)", () => {
  it("saves the trimmed name and clears it when the box is emptied", async () => {
    const { data } = setup();
    expect(await redirectOf(people.savePerson(IDLE, form({ id: P1, full_name: "First Member Test", kind: "member", t360_name: "  Invented T360 Name " })))).toBe(
      `/admin/people/${P1}?saved=1`,
    );
    expect((await data.getPerson(P1))?.t360Name).toBe("Invented T360 Name");
    await redirectOf(people.savePerson(IDLE, form({ id: P1, full_name: "First Member Test", kind: "member", t360_name: "" })));
    expect((await data.getPerson(P1))?.t360Name).toBeNull();
  });

  it("a name another person already has (ignoring case and spaces) is refused on the field, in plain words", async () => {
    const { data } = setup();
    await redirectOf(people.savePerson(IDLE, form({ id: P1, full_name: "First Member Test", kind: "member", t360_name: "Invented T360 Name" })));
    const result = await people.savePerson(IDLE, form({ id: P2, full_name: "Second Member Test", kind: "member", t360_name: "invented  t360 name" }));
    expect(result).toEqual({ status: "error", message: ADMIN_MESSAGES.checkForm, fieldErrors: { t360_name: T360_NAME_TAKEN } });
    expect((await data.getPerson(P2))?.t360Name).toBeNull();
  });

  it("a name that is too long never reaches the data", async () => {
    setup();
    const result = await people.savePerson(IDLE, form({ id: P1, full_name: "First Member Test", kind: "member", t360_name: "n".repeat(101) }));
    expect(result.fieldErrors).toEqual({ t360_name: "Keep the name in T360 to 100 characters or fewer." });
  });
});
