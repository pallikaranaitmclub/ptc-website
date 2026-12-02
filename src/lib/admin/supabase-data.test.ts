import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { adminErrorMessage } from "./messages";
import { SupabaseAdminData, toAdminError } from "./supabase-data";

describe("toAdminError (database refusals in plain words)", () => {
  it.each([
    [{ code: "42501", message: "new row violates row-level security policy" }, "not_allowed"],
    [{ code: "23505", message: 'duplicate key value violates unique constraint "meetings_number_key"' }, "duplicate"],
    [{ code: "P0001", message: "last_admin" }, "last_admin"],
    [{ code: "PT409", message: "move_or_delete_public_file_first" }, "public_file"],
    [{ code: "23503", message: "insert or update on table admin_users violates foreign key constraint" }, "not_found"],
    [{ code: "23514", message: "violates check constraint" }, "invalid"],
    [{ message: "TimeoutError: The operation was aborted" }, "unavailable"],
    [{ code: "XX000", message: "boom" }, "unexpected"],
  ])("%o -> %s", (error, code) => {
    expect(toAdminError(error).code).toBe(code);
  });

  it("explains the last-admin refusal and a taken meeting number", () => {
    expect(adminErrorMessage(toAdminError({ code: "P0001", message: "last_admin" }))).toBe(
      "You cannot remove the last admin. Add another admin first.",
    );
    expect(adminErrorMessage(toAdminError({ code: "23505", message: "meetings_number_key" }))).toMatch(/already has this number/);
  });
});

describe("adding and listing admins by email (admin_add_by_email, admin_list_admins)", () => {
  type Rpc = { fn: string; args: unknown };
  function stubDb(reply: (fn: string) => { data: unknown; error: { code?: string; message?: string } | null }) {
    const calls: Rpc[] = [];
    const db = {
      rpc: async (fn: string, args?: unknown) => {
        calls.push({ fn, args });
        return reply(fn);
      },
      from: () => {
        throw new Error("admins are read and added through the functions, not the table");
      },
    };
    return { calls, data: new SupabaseAdminData(db as unknown as SupabaseClient, "00000000-0000-4000-8000-00000000a001") };
  }

  it("adds by email through admin_add_by_email and sends only the email", async () => {
    const { calls, data } = stubDb(() => ({ data: null, error: null }));
    await data.addAdminByEmail("helper.test@example.com");
    expect(calls).toEqual([{ fn: "admin_add_by_email", args: { p_email: "helper.test@example.com" } }]);
  });

  it("PT404 no_confirmed_user becomes a plain message", async () => {
    const { data } = stubDb(() => ({ data: null, error: { code: "PT404", message: "no_confirmed_user" } }));
    const e = await data.addAdminByEmail("nobody@example.com").catch((err: unknown) => err);
    expect(e).toMatchObject({ code: "not_found", detail: "no_confirmed_user" });
    expect(adminErrorMessage(e)).toBe("That email has no confirmed account yet. Ask them to accept the invite first.");
  });

  it("42501 from either function means not an admin", async () => {
    const { data } = stubDb(() => ({ data: null, error: { code: "42501", message: "not_allowed" } }));
    expect(await data.listAdmins().catch((err: unknown) => err)).toMatchObject({ code: "not_allowed" });
    expect(await data.addAdminByEmail("a@example.com").catch((err: unknown) => err)).toMatchObject({ code: "not_allowed" });
  });

  it("lists admins with emails from admin_list_admins", async () => {
    const { calls, data } = stubDb(() => ({
      data: [
        { user_id: "u1", email: "one@example.com", added_at: "2026-12-01T00:00:00+00:00", added_by_email: null },
        { user_id: "u2", email: "two@example.com", added_at: "2026-12-02T05:30:00+00:00", added_by_email: "one@example.com" },
      ],
      error: null,
    }));
    expect(await data.listAdmins()).toEqual([
      { userId: "u1", email: "one@example.com", addedByEmail: null, createdAt: "2026-12-01T00:00:00.000Z" },
      { userId: "u2", email: "two@example.com", addedByEmail: "one@example.com", createdAt: "2026-12-02T05:30:00.000Z" },
    ]);
    expect(calls).toEqual([{ fn: "admin_list_admins", args: undefined }]);
  });
});
