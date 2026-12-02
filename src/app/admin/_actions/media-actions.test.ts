import { describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import type { AdminContext } from "@/lib/admin/auth";
import { FakeAdminData } from "@/lib/admin/fake-data";
import { FAKE_ADMIN } from "@/lib/admin/fake-users";
import { FakeStore } from "@/lib/forms/backend/fake";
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

import { prepareUpload } from "./media";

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
