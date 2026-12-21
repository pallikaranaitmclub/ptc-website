import { describe, expect, it, vi } from "vitest";
import { RoomError } from "@/lib/feedback/types";
import { HONEYPOT_FIELD, MESSAGES, TURNSTILE_FIELD } from "@/lib/forms/fields";
import { guestCheckIn, memberCheckIn, type CheckInDeps } from "./check-in";
import { DAY_MESSAGES } from "./messages";
import type { DayGateDoors, DaySessionDoors } from "./types";

const CODE = "0123456789abcdef";

function deps(over: Partial<CheckInDeps> = {}, door?: DayGateDoors["roomGuestCheckIn"]) {
  const roomGuestCheckIn = vi.fn(door ?? (async () => "new" as const));
  const verifyTurnstile = vi.fn(async (token: string) => token === "ok");
  const log = vi.fn();
  const d: CheckInDeps = {
    gate: { ok: true, gateSecret: "gate", ipHashSalt: "salt", verifyTurnstile, doors: { roomGuestCheckIn } },
    member: null,
    ip: "203.0.113.9",
    log,
    ...over,
  };
  return { d, roomGuestCheckIn, verifyTurnstile, log };
}

const guest = (over: Record<string, string> = {}) => ({
  full_name: "Priya Testguest",
  phone: "98765 00001",
  email: "",
  heard_from: "",
  consent: "yes",
  [TURNSTILE_FIELD]: "ok",
  ...over,
});

describe("guestCheckIn", () => {
  it("checks the person, cleans the inputs and calls the door", async () => {
    const { d, roomGuestCheckIn } = deps({}, async () => "came");
    const s = await guestCheckIn(CODE, guest({ email: " priya@example.com ", heard_from: "WhatsApp", email_opt_in: "yes" }), d);
    expect(s).toMatchObject({ status: "ok", outcome: "came", message: "Welcome, Priya. You're checked in. Thank you for registering." });
    const args = roomGuestCheckIn.mock.calls[0][0];
    expect(args).toMatchObject({ gateSecret: "gate", code: CODE, fullName: "Priya Testguest", phone: "+91 98765 00001", email: "priya@example.com", heardFrom: "WhatsApp", consent: true, emailOptIn: true });
    expect(args.ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(args.ipHash).not.toContain("203.0.113.9");
  });

  it("always asks Turnstile, even on a second check-in", async () => {
    const { d, roomGuestCheckIn, verifyTurnstile } = deps();
    const s = await guestCheckIn(CODE, guest({ [TURNSTILE_FIELD]: "bad" }), d);
    expect(s).toMatchObject({ status: "error", message: MESSAGES.turnstile });
    expect(verifyTurnstile).toHaveBeenCalledOnce();
    expect(roomGuestCheckIn).not.toHaveBeenCalled();
  });

  it("the honeypot looks like success and saves nothing", async () => {
    const { d, roomGuestCheckIn } = deps();
    const s = await guestCheckIn(CODE, guest({ [HONEYPOT_FIELD]: "Acme" }), d);
    expect(s.status).toBe("ok");
    expect(roomGuestCheckIn).not.toHaveBeenCalled();
  });

  it("refuses missing or bad fields with a message on each", async () => {
    const { d, roomGuestCheckIn } = deps();
    const s = await guestCheckIn(CODE, guest({ full_name: " ", phone: "12345", email: "nope", heard_from: "Radio", consent: "" }), d);
    expect(s.status).toBe("error");
    expect(s.fieldErrors).toEqual({
      full_name: MESSAGES.nameRequired,
      phone: MESSAGES.phoneInvalid,
      email: MESSAGES.emailInvalid,
      heard_from: MESSAGES.heardFrom,
      consent: MESSAGES.guestConsent,
    });
    expect(roomGuestCheckIn).not.toHaveBeenCalled();
    const noPhone = await guestCheckIn(CODE, guest({ phone: "" }), d);
    expect(noPhone.fieldErrors.phone).toBe(MESSAGES.phoneRequired);
  });

  it("is off when the forms are not set up or the IP is missing", async () => {
    expect((await guestCheckIn(CODE, guest(), deps({ gate: { ok: false } }).d)).status).toBe("error");
    expect((await guestCheckIn(CODE, guest(), deps({ ip: null }).d)).status).toBe("error");
  });

  it("maps the door's refusals", async () => {
    const closed = await guestCheckIn(CODE, guest(), deps({}, async () => Promise.reject(new RoomError("check_in_closed"))).d);
    expect(closed).toMatchObject({ status: "error", message: DAY_MESSAGES.checkInClosed });
    const limited = await guestCheckIn(CODE, guest(), deps({}, async () => Promise.reject(new RoomError("rate_limited"))).d);
    expect(limited).toMatchObject({ status: "error", message: MESSAGES.rateLimited });
    const phone = await guestCheckIn(CODE, guest(), deps({}, async () => Promise.reject(new RoomError("invalid_input", "phone"))).d);
    expect(phone.fieldErrors).toEqual({ phone: DAY_MESSAGES.phone });
    const broken = await guestCheckIn(CODE, guest(), deps({}, async () => Promise.reject(new Error("down"))).d);
    expect(broken.status).toBe("error");
  });

  it("says already in when the guest checked in before", async () => {
    const s = await guestCheckIn(CODE, guest(), deps({}, async () => "already").d);
    expect(s).toMatchObject({ status: "ok", outcome: "already", message: DAY_MESSAGES.alreadyIn });
  });
});

describe("memberCheckIn", () => {
  const member = (impl: DaySessionDoors["memberCheckIn"]) => ({ memberCheckIn: vi.fn(impl) }) as unknown as DaySessionDoors;

  it("checks in the signed-in member with one tap and returns the time", async () => {
    const m = member(async () => ({ checkedInAt: "2026-12-13T04:32:00.000Z", already: false }));
    const { d } = deps({ member: m });
    expect(await memberCheckIn(CODE, d)).toMatchObject({ status: "ok", checkedInAt: "2026-12-13T04:32:00.000Z", message: DAY_MESSAGES.checkedIn });
    expect(m.memberCheckIn).toHaveBeenCalledWith(CODE);
  });

  it("a second tap says already in with the first time", async () => {
    const { d } = deps({ member: member(async () => ({ checkedInAt: "2026-12-13T04:32:00.000Z", already: true })) });
    expect(await memberCheckIn(CODE, d)).toMatchObject({ status: "ok", checkedInAt: "2026-12-13T04:32:00.000Z", message: DAY_MESSAGES.alreadyIn });
  });

  it("refuses when not signed in as a member, or when check-in is closed", async () => {
    expect((await memberCheckIn(CODE, deps().d)).status).toBe("error");
    const { d } = deps({ member: member(async () => Promise.reject(new RoomError("check_in_closed"))) });
    expect(await memberCheckIn(CODE, d)).toMatchObject({ status: "error", message: DAY_MESSAGES.checkInClosed });
  });
});
