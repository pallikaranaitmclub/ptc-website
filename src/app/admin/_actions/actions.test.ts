import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import type { AdminContext } from "@/lib/admin/auth";
import { AdminError, type AdminData } from "@/lib/admin/types";
import { settingField } from "@/lib/admin/validate";
import { SETTING_KEYS } from "@/lib/content/settings";

/**
 * A1 and A2: every admin Server Action checks on the server, for each call,
 * that the caller is signed in and an admin, and refuses otherwise without
 * touching the data. The actions are called directly, as an attacker could.
 */

const ctx = vi.hoisted(() => ({ current: { state: "signed_out" } as AdminContext }));
vi.mock("@/lib/admin/auth", () => ({ getAdminContextForAction: async () => ctx.current }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import * as club from "./club";
import * as inbox from "./inbox";
import * as media from "./media";
import * as meetings from "./meetings";
import * as people from "./people";
import * as settings from "./settings";
import * as team from "./team";
import * as weekly from "./weekly";

/** A data object whose every method fails the test if called. */
function trapData(): AdminData {
  return new Proxy({} as AdminData, {
    get: (_t, name) => () => {
      throw new Error(`data.${String(name)} must not be called`);
    },
  });
}

const ACTIONS = Object.entries({ ...club, ...inbox, ...media, ...meetings, ...people, ...settings, ...team, ...weekly }).filter(
  (e): e is [string, (prev: typeof IDLE, fd: FormData) => Promise<typeof IDLE>] => typeof e[1] === "function",
);

/** A form that would be valid for any action, so only the gate can stop it. */
function fullForm(): FormData {
  const fd = new FormData();
  const id = "00000000-0000-4000-8000-000000000001";
  for (const [k, v] of Object.entries({
    id,
    user_id: id,
    email: "someone.test@example.com",
    status: "approved",
    handled: "true",
    number: "105",
    date: "2026-12-20",
    start_time: "16:00",
    end_time: "18:00",
    kind: "regular",
    intent: "publish",
    full_name: "Test Person",
    category: "meeting_award",
    title: "Best Speaker",
    person_id: id,
    meeting_number: "105",
    awarded_on: "2026-12-06",
    happened_on: "2026-12-13",
    question: "What is a test?",
    answer: "A check.",
    quote: "A test quote.",
    consent: "on",
    published: "on",
    direction: "up",
    role: "President",
    role_label: "Chief Guest",
    guest_person: id,
    guest_role: "Chief Guest",
    guest_message: "A leader's message.",
    note: "A note from the officer.",
    term_label: "2026-27",
    sort_order: "0",
    group: "105",
    content_type: "image/webp",
    meeting_id: id,
    name: "photos/105/a1b2c3d4-0001.webp",
    caption: "A caption",
    alt_text: "Members on stage",
    // meeting photos by kind: addPhotos and savePhoto take the kind too
    photo_kind: "poster",
    issue_number: "7",
    month: "2026-11",
    pdf_name: "newsletters/7/a1b2c3d4-0002.pdf",
  })) {
    fd.set(k, v);
  }
  return fd;
}

describe("admin Server Actions refuse without an admin session", () => {
  it("covers every exported action", () => {
    expect(ACTIONS.map(([name]) => name).sort()).toEqual(
      [
        "addAdmin",
        "removeAdmin",
        "saveMeeting", // takes each chief guest's message (guest_message)
        "addLeader", // a new leader (guest of honour) added from the meeting screen
        "savePerson",
        "saveSettings",
        "setGuestHandled",
        "deleteGuest",
        "setMessageHandled",
        "setWishStatus",
        // Wave 2: awards, journey, FAQs, testimonials and ExCom
        "saveAward",
        "deleteAward",
        "saveMilestone",
        "deleteMilestone",
        "saveFaq",
        "deleteFaq",
        "moveFaq",
        "saveTestimonial",
        "deleteTestimonial",
        "moveTestimonial",
        "saveOfficer", // takes the officer's note
        "deleteOfficer",
        // Gallery and newsletters
        "prepareUpload",
        "addPhotos", // takes photo_kind (poster, group, winner, moment)
        "savePhoto", // takes photo_kind
        "deletePhoto",
        "saveNewsletter",
        "deleteNewsletter",
        // Weekly emails: the master switch and the admin's own test send
        "saveWeeklySwitch",
        "sendWeeklyTest",
      ].sort(),
    );
  });

  for (const [name, action] of ACTIONS) {
    describe(name, () => {
      beforeEach(() => {
        ctx.current = { state: "signed_out" };
      });

      it("A1: refuses when signed out", async () => {
        ctx.current = { state: "signed_out" };
        const result = await action(IDLE, fullForm());
        expect(result).toEqual({ status: "error", message: ADMIN_MESSAGES.signedOut, fieldErrors: {} });
      });

      it("A2: refuses a signed-in non-admin", async () => {
        ctx.current = { state: "not_admin", user: { id: "00000000-0000-4000-8000-000000000009", email: "member@example.com" } };
        const result = await action(IDLE, fullForm());
        expect(result).toEqual({ status: "error", message: ADMIN_MESSAGES.notAdmin, fieldErrors: {} });
      });

      it("refuses when the admin area is not set up or the check fails", async () => {
        ctx.current = { state: "not_configured" };
        expect((await action(IDLE, fullForm())).status).toBe("error");
        ctx.current = { state: "unavailable" };
        expect((await action(IDLE, fullForm())).message).toBe(ADMIN_MESSAGES.unavailable);
      });

      it("never reaches the data for a non-admin, even with a data object present", async () => {
        // A context that claims not_admin must not leak a data object into the action.
        ctx.current = { state: "not_admin", user: { id: "x", email: null }, data: trapData() } as unknown as AdminContext;
        await expect(action(IDLE, fullForm())).resolves.toMatchObject({ status: "error" });
      });
    });
  }
});

describe("addAdmin adds by email (A8)", () => {
  const admin = { id: "00000000-0000-4000-8000-00000000a001", email: "admin.test@example.com" };
  function withData(addAdminByEmail: (email: string) => Promise<void>) {
    ctx.current = { state: "admin", user: admin, data: { addAdminByEmail } as unknown as AdminData };
  }
  const form = (email: string) => {
    const fd = new FormData();
    fd.set("email", email);
    return fd;
  };

  it("asks for an email address and never calls the database with a bad one", async () => {
    const add = vi.fn(async () => {});
    withData(add);
    const result = await team.addAdmin(IDLE, form("not-an-email"));
    expect(result.status).toBe("error");
    expect(result.fieldErrors.email).toBe("Enter an email address like name@example.com.");
    expect(add).not.toHaveBeenCalled();
  });

  it("sends the trimmed email and says it worked", async () => {
    const add = vi.fn(async () => {});
    withData(add);
    const result = await team.addAdmin(IDLE, form("  helper.test@example.com "));
    expect(add).toHaveBeenCalledWith("helper.test@example.com");
    expect(result).toEqual({ status: "ok", message: "Added. They can now sign in and use the admin pages.", fieldErrors: {} });
  });

  it("explains an email with no confirmed account in plain words", async () => {
    withData(async () => {
      throw new AdminError("not_found", "no_confirmed_user");
    });
    const result = await team.addAdmin(IDLE, form("invited.test@example.com"));
    expect(result.status).toBe("error");
    expect(result.message).toBe("That email has no confirmed account yet. Ask them to accept the invite first.");
  });
});

describe("photo kinds: every kind is refused without an admin session (K4)", () => {
  for (const kind of ["poster", "group", "winner", "moment"]) {
    it(`addPhotos and savePhoto refuse a ${kind} for signed-out callers and non-admins`, async () => {
      const fd = fullForm();
      fd.set("photo_kind", kind);
      ctx.current = { state: "signed_out" };
      expect(await media.addPhotos(IDLE, fd)).toEqual({ status: "error", message: ADMIN_MESSAGES.signedOut, fieldErrors: {} });
      expect(await media.savePhoto(IDLE, fd)).toEqual({ status: "error", message: ADMIN_MESSAGES.signedOut, fieldErrors: {} });
      ctx.current = { state: "not_admin", user: { id: "00000000-0000-4000-8000-000000000009", email: "member@example.com" }, data: trapData() } as unknown as AdminContext;
      expect(await media.addPhotos(IDLE, fd)).toEqual({ status: "error", message: ADMIN_MESSAGES.notAdmin, fieldErrors: {} });
      expect(await media.savePhoto(IDLE, fd)).toEqual({ status: "error", message: ADMIN_MESSAGES.notAdmin, fieldErrors: {} });
    });
  }
});

describe("the President's message is saved only by an admin", () => {
  const presidentForm = () => {
    const fd = new FormData();
    for (const k of SETTING_KEYS) if (!k.optional && k.kind !== "switch") fd.set(settingField(k.key), k.kind === "phone" ? "+91 90000 00055" : "Some text");
    fd.set(settingField("president.message"), "Welcome to our club.");
    fd.set(settingField("president.name"), "Test President");
    fd.set(settingField("president.consent"), "on");
    return fd;
  };

  it("refuses signed-out callers and non-admins without touching the data", async () => {
    ctx.current = { state: "signed_out" };
    expect(await settings.saveSettings(IDLE, presidentForm())).toEqual({ status: "error", message: ADMIN_MESSAGES.signedOut, fieldErrors: {} });
    ctx.current = { state: "not_admin", user: { id: "00000000-0000-4000-8000-000000000009", email: "member@example.com" }, data: trapData() } as unknown as AdminContext;
    expect(await settings.saveSettings(IDLE, presidentForm())).toEqual({ status: "error", message: ADMIN_MESSAGES.notAdmin, fieldErrors: {} });
  });

  it("an admin saves the message, the name and consent; consent decides whether they are public", async () => {
    const saveSettings = vi.fn(async () => {});
    ctx.current = { state: "admin", user: { id: "00000000-0000-4000-8000-00000000a001", email: "admin.test@example.com" }, data: { saveSettings } as unknown as AdminData };
    const result = await settings.saveSettings(IDLE, presidentForm());
    expect(result.status).toBe("ok");
    const rows = (saveSettings.mock.calls[0] as unknown as [{ key: string; value: unknown; isPublic: boolean }[]])[0];
    expect(rows.filter((r) => r.key.startsWith("president."))).toEqual([
      { key: "president.message", value: "Welcome to our club.", isPublic: true },
      { key: "president.name", value: "Test President", isPublic: true },
      { key: "president.consent", value: true, isPublic: true },
    ]);
  });
});
