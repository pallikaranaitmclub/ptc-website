import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROOM_MESSAGES } from "@/lib/feedback/messages";
import { TURNSTILE_FIELD } from "@/lib/forms/fields";
import type { CheckInDeps } from "@/lib/meeting-day/check-in";
import type { DaySessionDoors } from "@/lib/meeting-day/types";

/** The check-in Server Actions of /m/<code>: a bad code never reaches the doors; each runs the check-in pipeline. */

const runtime = vi.hoisted(() => ({ checkInDeps: vi.fn<() => Promise<CheckInDeps>>() }));
vi.mock("@/lib/meeting-day/runtime", () => runtime);

import { guestCheckInAction, memberCheckInAction } from "./check-in-actions";

const CODE = "0123456789abcdef";
const IDLE = { status: "idle" as const, message: "", fieldErrors: {} };
const form = (v: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, val] of Object.entries(v)) fd.set(k, val);
  return fd;
};

const roomGuestCheckIn = vi.fn(async () => "new" as const);
const memberCheckIn = vi.fn(async () => ({ checkedInAt: "2026-12-13T04:32:00.000Z", already: false }));

beforeEach(() => {
  vi.clearAllMocks();
  runtime.checkInDeps.mockResolvedValue({
    gate: { ok: true, gateSecret: "g", ipHashSalt: "s", verifyTurnstile: async (t) => t === "human", doors: { roomGuestCheckIn } },
    member: { memberCheckIn } as unknown as DaySessionDoors,
    ip: "203.0.113.9",
    log: () => {},
  });
});

describe("check-in actions", () => {
  it("a malformed code is not active and never reads the request", async () => {
    expect(await memberCheckInAction("NOPE", IDLE, form({}))).toMatchObject({ status: "error", message: ROOM_MESSAGES.notActive });
    expect(await guestCheckInAction("x", IDLE, form({}))).toMatchObject({ status: "error", message: ROOM_MESSAGES.notActive });
    expect(runtime.checkInDeps).not.toHaveBeenCalled();
  });

  it("a member checks in with one tap", async () => {
    expect(await memberCheckInAction(CODE, IDLE, form({}))).toMatchObject({ status: "ok", checkedInAt: "2026-12-13T04:32:00.000Z" });
    expect(memberCheckIn).toHaveBeenCalledWith(CODE);
  });

  it("a guest checks in through the form", async () => {
    const s = await guestCheckInAction(CODE, IDLE, form({ full_name: "Meena Walkin", phone: "9876500009", consent: "yes", [TURNSTILE_FIELD]: "human" }));
    expect(s).toMatchObject({ status: "ok", outcome: "new" });
    expect(roomGuestCheckIn).toHaveBeenCalledOnce();
  });
});
