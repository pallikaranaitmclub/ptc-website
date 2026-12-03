import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { adminErrorMessage } from "./messages";
import { SupabaseAdminData, storageError, toAdminError } from "./supabase-data";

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

  it("names a second published poster for a meeting (photos_one_published_poster)", () => {
    const e = toAdminError({ code: "23505", message: 'duplicate key value violates unique constraint "photos_one_published_poster"' });
    expect(e).toMatchObject({ code: "duplicate", detail: "poster" });
    expect(adminErrorMessage(e)).toBe("This meeting already has a poster on the website. Unpublish that poster first, then publish this one.");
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

describe("storageError (Storage API refusals in plain words)", () => {
  it.each([
    [{ message: "new row violates row-level security policy", status: 400, statusCode: "403" }, "storage_refused"],
    [{ message: "Unauthorized", status: 403 }, "storage_refused"],
    [{ message: "Object not found", status: 400, statusCode: "404" }, "not_found"],
    [{ message: "The resource already exists", status: 409 }, "duplicate"],
    [{ message: "TypeError: fetch failed" }, "unavailable"],
    [{ message: "Internal", status: 500 }, "unexpected"],
  ])("%o -> %s", (error, code) => {
    expect(storageError(error).code).toBe(code);
  });

  it("explains a refused move into public-media", () => {
    expect(adminErrorMessage(storageError({ message: "new row violates row-level security policy", statusCode: "403" }))).toMatch(/would not make this file public/);
  });
});

describe("gallery storage calls use the admin's session and keep files private first", () => {
  function storageStub() {
    const calls: { bucket: string; fn: string; args: unknown[] }[] = [];
    const from = (bucket: string) =>
      new Proxy(
        {},
        {
          get: (_t, fn: string) =>
            async (...args: unknown[]) => {
              calls.push({ bucket, fn, args });
              if (fn === "createSignedUploadUrl") return { data: { signedUrl: `https://x.supabase.co/storage/v1/object/upload/sign/${bucket}/${args[0]}?token=t`, token: "t", path: args[0] }, error: null };
              if (fn === "move") return { data: { message: "Successfully moved" }, error: null };
              return { data: [], error: null };
            },
        },
      );
    return { db: { storage: { from } } as unknown as SupabaseClient, calls };
  }

  it("asks for upload links in private-media only, and moves between buckets keeping the name", async () => {
    const { db, calls } = storageStub();
    const data = new SupabaseAdminData(db, "00000000-0000-4000-a000-00000000a001");
    const target = await data.createUploadUrl("photos/105/abcdef12-3456.webp");
    expect(target.url).toContain("/object/upload/sign/private-media/photos/105/abcdef12-3456.webp");
    await data.moveFile("photos/105/abcdef12-3456.webp", "private-media", "public-media");
    expect(calls).toEqual([
      { bucket: "private-media", fn: "createSignedUploadUrl", args: ["photos/105/abcdef12-3456.webp"] },
      { bucket: "private-media", fn: "move", args: ["photos/105/abcdef12-3456.webp", "photos/105/abcdef12-3456.webp", { destinationBucket: "public-media" }] },
    ]);
    await expect(data.createUploadUrl("../people/x.webp")).rejects.toThrow();
  });
});
