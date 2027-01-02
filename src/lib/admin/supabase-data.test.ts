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
      { userId: "u1", email: "one@example.com", addedByEmail: null, createdAt: "2026-12-01T00:00:00.000Z", secondStep: null, secondStepConfirmedAt: null, secondStepSetUpAt: null },
      { userId: "u2", email: "two@example.com", addedByEmail: "one@example.com", createdAt: "2026-12-02T05:30:00.000Z", secondStep: null, secondStepConfirmedAt: null, secondStepSetUpAt: null },
    ]);
    expect(calls).toEqual([{ fn: "admin_list_admins", args: undefined }]);
  });

  it("lists each admin's two-step sign-in when the database returns it", async () => {
    const { data } = stubDb(() => ({
      data: [
        { user_id: "u1", email: "one@example.com", added_at: "2026-12-01T00:00:00+00:00", added_by_email: null, second_step: "confirmed", second_step_confirmed_at: "2027-01-02T04:00:00+00:00", second_step_set_up_at: "2027-01-02T03:59:00+00:00" },
        { user_id: "u2", email: "two@example.com", added_at: "2026-12-02T05:30:00+00:00", added_by_email: "one@example.com", second_step: "waiting", second_step_confirmed_at: null, second_step_set_up_at: "2027-01-03T10:00:00+00:00" },
        { user_id: "u3", email: "three@example.com", added_at: "2026-12-03T05:30:00+00:00", added_by_email: "one@example.com", second_step: "none", second_step_confirmed_at: null, second_step_set_up_at: null },
      ],
      error: null,
    }));
    expect((await data.listAdmins()).map((a) => [a.secondStep, a.secondStepConfirmedAt, a.secondStepSetUpAt])).toEqual([
      ["confirmed", "2027-01-02T04:00:00.000Z", "2027-01-02T03:59:00.000Z"],
      ["waiting", null, "2027-01-03T10:00:00.000Z"],
      ["none", null, null],
    ]);
  });

  it("confirms another admin's two-step sign-in and turns the switch on through the database functions", async () => {
    const { calls, data } = stubDb(() => ({ data: null, error: null }));
    await data.confirmSecondStep("u2");
    await data.requireSecondStep();
    expect(calls).toEqual([
      { fn: "admin_confirm_second_step", args: { p_user_id: "u2" } },
      { fn: "admin_require_second_step", args: undefined },
    ]);
  });

  it.each([
    [{ code: "PT409", message: "needs_two_confirmed_admins" }, "second_step", "needs_two_confirmed_admins"],
    [{ code: "PT409", message: "second_step_not_set_up" }, "second_step", "second_step_not_set_up"],
    [{ code: "PT409", message: "second_step_older_than_admin" }, "second_step", "second_step_older_than_admin"],
    [{ code: "PT404", message: "not_an_admin" }, "not_found", "admin"],
    [{ code: "P0001", message: "last_confirmed_admin" }, "last_admin", "confirmed"],
    [{ code: "P0001", message: "last_admin" }, "last_admin", null],
    [{ code: "42501", message: "not_allowed" }, "not_allowed", null],
  ])("two-step refusal %j reads as %s (%s)", (error, code, detail) => {
    const e = toAdminError(error);
    expect([e.code, e.detail]).toEqual([code, detail]);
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

describe("leaders' messages and officer notes reach the tables through the admin's session (L3)", () => {
  type Call = { table: string; op: string; payload?: unknown; columns?: string };
  function stubDb(rows: unknown) {
    const calls: Call[] = [];
    const db = {
      from: (table: string) => {
        const q: Record<string, unknown> = {};
        const chain = (op: string) => (payload?: unknown) => {
          if (["insert", "update", "upsert", "delete"].includes(op)) calls.push({ table, op, payload });
          if (op === "select") calls.push({ table, op, columns: payload as string });
          return q;
        };
        for (const op of ["insert", "update", "upsert", "delete", "select", "eq", "not", "order", "limit", "single", "maybeSingle"]) q[op] = chain(op);
        q.then = (resolve: (r: unknown) => unknown) => resolve({ data: rows, error: null });
        return q;
      },
    };
    return { calls, data: new SupabaseAdminData(db as unknown as SupabaseClient, "00000000-0000-4000-8000-00000000a001") };
  }
  const A = "00000000-0000-4000-8000-000000000001";

  it("setMeetingGuests upserts each guest with their message", async () => {
    const { calls, data } = stubDb([]);
    await data.setMeetingGuests(A, [{ personId: A, roleLabel: "District Director", message: "Line one\nLine two" }]);
    expect(calls.find((c) => c.op === "upsert")).toEqual({
      table: "meeting_guests",
      op: "upsert",
      payload: [{ meeting_id: A, person_id: A, role_label: "District Director", sort_order: 0, message: "Line one\nLine two" }],
    });
  });

  it("listMeetingGuests reads the message", async () => {
    const { calls, data } = stubDb([{ person_id: A, role_label: "Chief Guest", sort_order: 0, message: "Hello" }]);
    expect(await data.listMeetingGuests(A)).toEqual([{ personId: A, roleLabel: "Chief Guest", message: "Hello" }]);
    expect(calls.find((c) => c.op === "select")?.columns).toContain("message");
  });

  it("deleteGuest deletes the row through the admin's session, and a missing row is not_found", async () => {
    const hit = stubDb([{ id: A }]);
    await hit.data.deleteGuest(A);
    expect(hit.calls.find((c) => c.op === "delete")?.table).toBe("guest_registrations");
    await expect(stubDb([]).data.deleteGuest(A)).rejects.toMatchObject({ code: "not_found" });
  });

  it("setGuestStage writes the stage and its date through the admin's session (audited by the table's trigger)", async () => {
    const hit = stubDb([{ id: A }]);
    await hit.data.setGuestStage(A, "came", "2026-12-06");
    expect(hit.calls.find((c) => c.op === "update")).toEqual({ table: "guest_registrations", op: "update", payload: { stage: "came", came_on: "2026-12-06" } });
    await hit.data.setGuestStage(A, "joined", "2026-12-20");
    expect(hit.calls.filter((c) => c.op === "update").at(-1)?.payload).toEqual({ stage: "joined", joined_on: "2026-12-20" });
    await expect(stubDb([]).data.setGuestStage(A, "came", "2026-12-06")).rejects.toMatchObject({ code: "not_found" });
  });

  it("listGuestRegistrations reads who invited, the stage, the opt-in and the sent emails", async () => {
    const { calls, data } = stubDb([
      {
        id: A, full_name: "Priya Testguest", phone: "+91 90000 00101", email: null, visit_date: "2026-12-06", heard_from: null, alert_status: "sent",
        handled: false, created_at: "2026-12-01T06:00:00+00:00", invited_by: A, email_opt_in_at: null, stage: "came", came_on: "2026-12-06",
        came_again_on: null, joined_on: null, emails_stopped_at: null, inviter: { full_name: "Asha Testmember" },
        guest_email_log: [{ message: "welcome", status: "sent" }, { message: "reminder", status: "failed" }],
      },
    ]);
    expect((await data.listGuestRegistrations())[0]).toMatchObject({
      invitedBy: { id: A, name: "Asha Testmember" }, stage: "came", cameOn: "2026-12-06", emailOptIn: false, emailsStopped: false, emailsSent: ["welcome"],
    });
    expect(calls.find((c) => c.op === "select")?.columns).toContain("inviter:people!guest_registrations_invited_by_fkey(full_name)");
  });

  it("deploy order: before the guest invites migration, listGuestRegistrations falls back to the old columns instead of failing", async () => {
    for (const code of ["42703", "PGRST200"]) {
      const selects: string[] = [];
      const db = {
        from: () => {
          let columns = "";
          const q: Record<string, unknown> = {};
          for (const op of ["eq", "order", "limit"]) q[op] = () => q;
          q.select = (c: string) => ((columns = c), selects.push(c), q);
          q.then = (resolve: (r: unknown) => unknown) =>
            resolve(
              columns.includes("stage")
                ? { data: null, error: { code, message: "column guest_registrations.stage does not exist" } }
                : {
                    data: [{ id: A, full_name: "Priya Testguest", phone: "+91 90000 00101", email: null, visit_date: "2026-12-06", heard_from: null, alert_status: "sent", handled: false, created_at: "2026-12-01T06:00:00+00:00" }],
                    error: null,
                  },
            );
          return q;
        },
      };
      const data = new SupabaseAdminData(db as unknown as SupabaseClient, "00000000-0000-4000-8000-00000000a001");
      expect(await data.listGuestRegistrations()).toEqual([
        expect.objectContaining({ id: A, fullName: "Priya Testguest", invitedBy: null, stage: "registered", cameOn: null, emailOptIn: false, emailsStopped: false, emailsSent: [] }),
      ]);
      expect(selects).toHaveLength(2);
      expect(selects[1]).not.toContain("stage");
    }
  });

  it("saveOfficer writes the note and listOfficers reads it", async () => {
    const { calls, data } = stubDb({ id: A });
    await data.saveOfficer(null, { personId: A, role: "Secretary", termLabel: "2026-27", sortOrder: 4, note: "A note" });
    expect(calls.find((c) => c.op === "insert")?.payload).toEqual({ person_id: A, role: "Secretary", term_label: "2026-27", sort_order: 4, note: "A note" });
    const list = stubDb([{ id: A, person_id: A, role: "Secretary", term_label: "2026-27", sort_order: 4, note: "A note", people: { full_name: "Officer Test" } }]);
    expect((await list.data.listOfficers())[0]).toMatchObject({ note: "A note", personName: "Officer Test" });
    expect(list.calls.find((c) => c.op === "select")?.columns).toContain("note");
  });
});

describe("role board reads and the Name in T360 through the admin's session (AC8, AC9)", () => {
  type Call = { table: string; op: string; args: unknown[] };
  /** Records every query step; each table answers with its own rows. */
  function stubDb(rowsFor: (table: string, calls: Call[]) => unknown) {
    const calls: Call[] = [];
    const db = {
      from: (table: string) => {
        const q: Record<string, unknown> = {};
        const mine: Call[] = [];
        for (const op of ["insert", "update", "upsert", "delete", "select", "eq", "neq", "gt", "in", "not", "order", "limit", "single", "maybeSingle"]) {
          q[op] = (...args: unknown[]) => {
            const call = { table, op, args };
            calls.push(call);
            mine.push(call);
            return q;
          };
        }
        // select(..., { head: true, count: "exact" }) answers with a count and no rows
        const head = () => mine.some((c) => c.op === "select" && (c.args[1] as { head?: boolean } | undefined)?.head === true);
        q.then = (resolve: (r: unknown) => unknown) =>
          resolve(head() ? { data: null, count: rowsFor(table, mine), error: null } : { data: rowsFor(table, mine), error: null });
        return q;
      },
    };
    return { calls, data: new SupabaseAdminData(db as unknown as SupabaseClient, "00000000-0000-4000-8000-00000000a001") };
  }
  const A = "00000000-0000-4000-8000-000000000001";
  const T = "aaaaaaaa-0000-4000-8000-000000000001";
  const person = { fullName: "Test Person", kind: "member" as const, bio: null, phone: null, email: null, consentProfile: false, consentPhoto: false, consentPhone: false, consentEmail: false };

  it("savePerson writes t360_name when the form gives it, and leaves it alone when a caller does not", async () => {
    const withName = stubDb(() => [{ id: A }]);
    await withName.data.savePerson(A, { ...person, t360Name: "Invented T360 Name" });
    expect(withName.calls.find((c) => c.op === "update")?.args[0]).toMatchObject({ t360_name: "Invented T360 Name" });
    const cleared = stubDb(() => [{ id: A }]);
    await cleared.data.savePerson(A, { ...person, t360Name: null });
    expect(cleared.calls.find((c) => c.op === "update")?.args[0]).toMatchObject({ t360_name: null });
    const without = stubDb(() => ({ id: A }));
    await without.data.savePerson(null, person);
    expect(without.calls.find((c) => c.op === "insert")?.args[0]).not.toHaveProperty("t360_name");
  });

  it("savePerson writes photo_path only when the photo flow gives it (null clears it)", async () => {
    const withPhoto = stubDb(() => [{ id: A }]);
    await withPhoto.data.savePerson(A, { ...person, photoPath: "private-media/people/c0ffee00-0001.webp" });
    expect(withPhoto.calls.find((c) => c.op === "update")?.args[0]).toMatchObject({ photo_path: "private-media/people/c0ffee00-0001.webp" });
    const removed = stubDb(() => [{ id: A }]);
    await removed.data.savePerson(A, { ...person, photoPath: null });
    expect(removed.calls.find((c) => c.op === "update")?.args[0]).toMatchObject({ photo_path: null });
    const without = stubDb(() => [{ id: A }]);
    await without.data.savePerson(A, person);
    expect(without.calls.find((c) => c.op === "update")?.args[0]).not.toHaveProperty("photo_path");
  });

  it("getPerson reads t360_name", async () => {
    const { calls, data } = stubDb(() => ({
      id: A,
      full_name: "Test Person",
      kind: "member",
      bio: null,
      phone: null,
      email: null,
      photo_path: null,
      consent_profile: false,
      consent_photo: false,
      consent_phone: false,
      consent_email: false,
      t360_name: "Invented T360 Name",
    }));
    expect(await data.getPerson(A)).toMatchObject({ t360Name: "Invented T360 Name" });
    expect(String(calls.find((c) => c.op === "select")?.args[0])).toContain("t360_name");
  });

  it("a taken Name in T360 (the unique index on people.t360_name) is explained in plain words", () => {
    const e = toAdminError({ code: "23505", message: 'duplicate key value violates unique constraint "people_t360_name_unique"' });
    expect(e).toMatchObject({ code: "duplicate", detail: "t360_name" });
    expect(adminErrorMessage(e)).toBe("Another person already has this name in T360. Each name in T360 can belong to one person only.");
  });

  it("listT360Meetings reads t360_meetings by date", async () => {
    const { calls, data } = stubDb(() => [
      { t360_meeting_id: T, meeting_date: "2026-12-20", t360_number: 105, start_time: "16:00:00", end_time: "18:00:00", agenda_url: null },
    ]);
    expect(await data.listT360Meetings()).toEqual([{ t360MeetingId: T, meetingDate: "2026-12-20", number: 105, startTime: "16:00:00", endTime: "18:00:00", agendaUrl: null }]);
    expect(calls.map((c) => [c.table, c.op])).toContainEqual(["t360_meetings", "order"]);
    expect(calls.find((c) => c.op === "order")?.args[0]).toBe("meeting_date");
  });

  it("listMeetingRoles reads the roles of the given meetings with the linked person's name, and asks nothing for no meetings", async () => {
    const { calls, data } = stubDb(() => [
      {
        id: A,
        t360_role_id: T,
        t360_meeting_id: T,
        role_name: "Timer",
        classification: "Tag roles",
        status: "booked",
        t360_name: "Raw Name Test",
        person_id: A,
        people: { full_name: "Site Name Test" },
      },
    ]);
    expect(await data.listMeetingRoles([T])).toEqual([
      { id: A, t360RoleId: T, t360MeetingId: T, roleName: "Timer", classification: "Tag roles", status: "booked", t360Name: "Raw Name Test", personId: A, personName: "Site Name Test" },
    ]);
    expect(calls.find((c) => c.op === "in")).toEqual({ table: "meeting_roles", op: "in", args: ["t360_meeting_id", [T]] });
    const none = stubDb(() => {
      throw new Error("no query for no meetings");
    });
    expect(await none.data.listMeetingRoles([])).toEqual([]);
    expect(none.calls).toEqual([]);
  });

  it("t360SyncSummary reads the newest ok run, the newest real run (never a wrong-secret call) and the wrong-secret calls of the last hour", async () => {
    const { calls, data } = stubDb((_t, mine) => {
      if (mine.some((c) => c.op === "gt")) return 4;
      if (mine.some((c) => c.op === "eq")) return [{ ran_at: "2026-12-11T02:31:00+00:00" }];
      return [{ ran_at: "2026-12-11T05:31:00+00:00", outcome: "refused", error_code: "bad_agenda_url" }];
    });
    const before = Date.now();
    expect(await data.t360SyncSummary()).toEqual({
      lastOkAt: "2026-12-11T02:31:00.000Z",
      lastRun: { ranAt: "2026-12-11T05:31:00.000Z", outcome: "refused", errorCode: "bad_agenda_url" },
      wrongSecretLastHour: 4,
    });
    expect(calls.filter((c) => c.op === "eq")).toEqual([
      { table: "t360_sync_runs", op: "eq", args: ["outcome", "ok"] },
      { table: "t360_sync_runs", op: "eq", args: ["outcome", "unauthorized"] },
    ]);
    expect(calls.filter((c) => c.op === "neq")).toEqual([{ table: "t360_sync_runs", op: "neq", args: ["outcome", "unauthorized"] }]);
    const since = calls.find((c) => c.op === "gt");
    expect(since?.args[0]).toBe("ran_at");
    expect(Math.abs(Date.parse(String(since?.args[1])) - (before - 3600_000))).toBeLessThan(5_000);
    expect(calls.find((c) => c.op === "select" && (c.args[1] as { head?: boolean } | undefined)?.head)?.args[1]).toEqual({ count: "exact", head: true });
    const never = stubDb((_t, mine) => (mine.some((c) => c.op === "gt") ? 0 : []));
    expect(await never.data.t360SyncSummary()).toEqual({ lastOkAt: null, lastRun: null, wrongSecretLastHour: 0 });
  });
});

describe("visitor stats (admin_visitor_stats)", () => {
  function stubDb(reply: { data: unknown; error: { code?: string; message?: string } | null }) {
    const calls: { fn: string; args: unknown }[] = [];
    const db = {
      rpc: async (fn: string, args?: unknown) => (calls.push({ fn, args }), reply),
      from: () => {
        throw new Error("visits are summed in the database, never read row by row");
      },
    };
    return { calls, data: new SupabaseAdminData(db as unknown as SupabaseClient, "00000000-0000-4000-8000-00000000a001") };
  }

  it("asks the database for the sums of the range and maps them", async () => {
    const { calls, data } = stubDb({
      data: {
        views: 7,
        uniques: 3,
        conversions: { guest_registration: 1, contact: 0, rsvp: 2 },
        daily: [{ day: "2026-12-02", views: 7, uniques: 3 }],
        pages: [{ key: "/visit", views: 3, uniques: 2 }],
        sources: [],
        campaigns: [],
        devices: [{ key: "phone", views: 7, uniques: 3 }],
        countries: [],
      },
      error: null,
    });
    const s = await data.visitorStats("2026-12-02", "2026-12-02");
    expect(calls).toEqual([{ fn: "admin_visitor_stats", args: { p_from: "2026-12-02", p_to: "2026-12-02" } }]);
    expect(s).toMatchObject({ views: 7, uniques: 3, conversions: { guestRegistration: 1, contact: 0, rsvp: 2 }, pages: [{ key: "/visit", views: 3, uniques: 2 }] });
  });

  it("42501 means not an admin; a bad range is refused before any call", async () => {
    const { data } = stubDb({ data: null, error: { code: "42501", message: "not_allowed" } });
    expect(await data.visitorStats("2026-12-01", "2026-12-02").catch((e: unknown) => e)).toMatchObject({ code: "not_allowed" });
    const empty = stubDb({ data: null, error: null });
    expect(await empty.data.visitorStats("2026-12-02", "2026-12-01").catch((e: unknown) => e)).toMatchObject({ code: "invalid" });
    expect(empty.calls).toEqual([]);
  });
});

describe("weekly emails status through the admin's session", () => {
  type Call = { table: string; op: string; args: unknown[] };
  function stubDb(rowsFor: (table: string) => unknown) {
    const calls: Call[] = [];
    const db = {
      from: (table: string) => {
        const q: Record<string, unknown> = {};
        for (const op of ["select", "eq", "order", "limit"]) {
          q[op] = (...args: unknown[]) => {
            calls.push({ table, op, args });
            return q;
          };
        }
        q.then = (resolve: (r: unknown) => unknown) => resolve({ data: rowsFor(table), error: null });
        return q;
      },
    };
    return { calls, data: new SupabaseAdminData(db as unknown as SupabaseClient, "00000000-0000-4000-8000-00000000a001") };
  }
  const M = "33333333-0000-4000-8000-000000000001";
  const P = "11111111-0000-4000-8000-000000000001";

  it("reads the newest run, counts the meeting's log by message, and lists the people with the emails off", async () => {
    const { calls, data } = stubDb((t) =>
      t === "weekly_email_runs"
        ? [{ ran_at: "2026-12-02T13:00:00+00:00", outcome: "ok", meeting_number: 105, message: "roles_open", sent: 2, failed: 0, error_codes: [] }]
        : t === "weekly_email_log"
          ? [
              { message: "roles_open", status: "sent", updated_at: "2026-12-02T13:00:00+00:00" },
              { message: "roles_open", status: "failed", updated_at: "2026-12-02T13:00:00+00:00" },
              { message: "roles_open", status: "sending", updated_at: "2026-12-02T13:00:00+00:00" },
              { message: "roles_open", status: "sending", updated_at: "2026-12-02T13:10:00+00:00" },
            ]
          : [{ id: P }],
    );
    // At 13:20 the first sending row is 20 minutes old (stuck: counts as failed), the second 10 minutes (in progress).
    expect(await data.weeklyStatus(M, new Date("2026-12-02T13:20:00Z"))).toEqual({
      lastRun: { ranAt: "2026-12-02T13:00:00.000Z", outcome: "ok", meetingNumber: 105, message: "roles_open", sent: 2, failed: 0, codes: [] },
      counts: [{ message: "roles_open", sent: 1, failed: 2, sending: 1 }],
      emailsOff: [P],
    });
    expect(calls.filter((c) => c.op === "eq")).toEqual([
      { table: "weekly_email_log", op: "eq", args: ["meeting_id", M] },
      { table: "people", op: "eq", args: ["weekly_emails", false] },
    ]);
    expect(calls.find((c) => c.table === "weekly_email_runs" && c.op === "order")?.args).toEqual(["ran_at", { ascending: false }]);
  });

  it("with no meeting the log is not read; no runs is a null last run", async () => {
    const { calls, data } = stubDb(() => []);
    expect(await data.weeklyStatus(null, new Date())).toEqual({ lastRun: null, counts: [], emailsOff: [] });
    expect(calls.some((c) => c.table === "weekly_email_log")).toBe(false);
  });

  it("asks admin_weekly_test_slot before a test send; 42501 means not an admin", async () => {
    const calls: { fn: string; args: unknown }[] = [];
    const reply = (data: unknown, error: unknown = null) => ({
      rpc: async (fn: string, args?: unknown) => (calls.push({ fn, args }), { data, error }),
    });
    expect(await new SupabaseAdminData(reply(true) as unknown as SupabaseClient, "00000000-0000-4000-8000-00000000a001").weeklyTestSlot()).toBe(true);
    expect(await new SupabaseAdminData(reply(false) as unknown as SupabaseClient, "00000000-0000-4000-8000-00000000a001").weeklyTestSlot()).toBe(false);
    expect(calls.map((c) => c.fn)).toEqual(["admin_weekly_test_slot", "admin_weekly_test_slot"]);
    const refused = new SupabaseAdminData(reply(null, { code: "42501", message: "not_allowed" }) as unknown as SupabaseClient, "00000000-0000-4000-8000-00000000a001");
    expect(await refused.weeklyTestSlot().catch((e: unknown) => e)).toMatchObject({ code: "not_allowed" });
  });
});
