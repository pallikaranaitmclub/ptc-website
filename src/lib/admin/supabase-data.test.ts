import { describe, expect, it } from "vitest";
import { adminErrorMessage } from "./messages";
import { toAdminError } from "./supabase-data";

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
