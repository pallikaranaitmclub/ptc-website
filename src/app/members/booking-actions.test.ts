import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE } from "@/lib/admin/action-state";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { MEMBER_MESSAGES } from "@/lib/members/messages";
import { MemberError } from "@/lib/members/types";
import { EMPTY_DETAILS } from "@/lib/roles/site-booking";

/** The member booking Server Actions: book, withdraw and role details, in plain words. Invented names only. */

const auth = vi.hoisted(() => ({
  requestMemberCode: vi.fn(),
  verifyMemberCode: vi.fn(),
  getMemberContextForAction: vi.fn<() => Promise<unknown>>(),
}));
vi.mock("@/lib/members/auth", () => auth);
vi.mock("@/lib/admin/auth", () => ({ signOut: vi.fn() }));
const refresh = vi.hoisted(() => ({ refreshPublic: vi.fn() }));
vi.mock("@/lib/admin/revalidate", () => refresh);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { bookRoleAction, saveRoleDetailsAction, withdrawRoleAction } from "./actions";

const SLOT = "7b0a2d00-0000-4000-8000-000000000901";
const form = (values: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
};

function member(roleName = "Prepared Speaker 3") {
  const data = {
    bookRole: vi.fn(async () => {}),
    withdrawRole: vi.fn(async () => {}),
    updateRoleDetails: vi.fn(async () => {}),
    myRoles: vi.fn(async () => [{ slotId: SLOT, meetingNumber: 106, startsAt: "2027-01-03T10:30:00.000Z", roleName, details: EMPTY_DETAILS }]),
  };
  auth.getMemberContextForAction.mockResolvedValue({ state: "member", user: { id: "u", email: null }, profile: {}, data });
  return data;
}

beforeEach(() => vi.clearAllMocks());

describe("book and withdraw", () => {
  it("books the slot and refreshes the meeting pages", async () => {
    const data = member();
    expect(await bookRoleAction(IDLE, form({ slot_id: SLOT }))).toMatchObject({ status: "ok", message: MEMBER_MESSAGES.booked });
    expect(data.bookRole).toHaveBeenCalledWith(SLOT);
    expect(refresh.refreshPublic).toHaveBeenCalledWith(CONTENT_TAGS.meetings);
  });

  it.each([
    ["just_taken", MEMBER_MESSAGES.justTaken],
    ["already_has_role", "You already have a role in this meeting"],
    ["meeting_started", MEMBER_MESSAGES.meetingStarted],
  ] as const)("a refused booking (%s) says so in plain words", async (code, message) => {
    const data = member();
    data.bookRole.mockRejectedValueOnce(new MemberError(code));
    expect(await bookRoleAction(IDLE, form({ slot_id: SLOT }))).toMatchObject({ status: "error", message });
    expect(refresh.refreshPublic).not.toHaveBeenCalled();
  });

  it("withdraws, and within 24 hours tells the member to ask the VPE", async () => {
    const data = member();
    expect(await withdrawRoleAction(IDLE, form({ slot_id: SLOT }))).toMatchObject({ status: "ok", message: MEMBER_MESSAGES.withdrawn });
    data.withdrawRole.mockRejectedValueOnce(new MemberError("withdraw_closed"));
    expect(await withdrawRoleAction(IDLE, form({ slot_id: SLOT }))).toMatchObject({ status: "error", message: MEMBER_MESSAGES.withdrawClosed });
  });

  it("a signed-out visitor or a bad slot id never reaches the database", async () => {
    auth.getMemberContextForAction.mockResolvedValue({ state: "signed_out" });
    expect(await bookRoleAction(IDLE, form({ slot_id: SLOT }))).toMatchObject({ status: "error", message: MEMBER_MESSAGES.signedOut });
    const data = member();
    expect(await bookRoleAction(IDLE, form({ slot_id: "nope" }))).toMatchObject({ status: "error" });
    expect(data.bookRole).not.toHaveBeenCalled();
  });
});

describe("role details", () => {
  it("saves only the fields of the member's own role's kind", async () => {
    const data = member();
    const r = await saveRoleDetailsAction(IDLE, form({ slot_id: SLOT, speech_title: " My Talk ", pathways_level: "2", minutes_min: "5", minutes_max: "7", word: "ignored" }));
    expect(r).toMatchObject({ status: "ok", message: MEMBER_MESSAGES.detailsSaved });
    expect(data.updateRoleDetails).toHaveBeenCalledWith(SLOT, { ...EMPTY_DETAILS, speechTitle: "My Talk", pathwaysLevel: 2, minutesMin: 5, minutesMax: 7 });
  });

  it("shows field errors and saves nothing", async () => {
    const data = member("Grammarian");
    const r = await saveRoleDetailsAction(IDLE, form({ slot_id: SLOT, word: "w".repeat(51) }));
    expect(r.status).toBe("error");
    expect(Object.keys(r.fieldErrors)).toEqual(["word"]);
    expect(data.updateRoleDetails).not.toHaveBeenCalled();
  });

  it("someone else's slot is refused (it is not among the member's roles)", async () => {
    const data = member();
    const r = await saveRoleDetailsAction(IDLE, form({ slot_id: "7b0a2d00-0000-4000-8000-000000000999", speech_title: "x" }));
    expect(r).toMatchObject({ status: "error", message: MEMBER_MESSAGES.notYourRole });
    expect(data.updateRoleDetails).not.toHaveBeenCalled();
  });
});
