import { beforeEach, describe, expect, it, vi } from "vitest";

/** The guest stop link's form (a POST): it calls guest_emails_stop through the doors backend (scenario 6). */

const runtime = vi.hoisted(() => ({
  value: { ok: true, backend: { guestEmailsStop: vi.fn<(t: string | null) => Promise<boolean>>(async () => true) } } as Record<string, unknown>,
}));
vi.mock("@/lib/forms/runtime", () => ({ getFormsRuntime: () => runtime.value }));

import { stopGuestEmailsAction } from "./actions";

const TOKEN = "cd".repeat(32);
const form = (token: string) => {
  const fd = new FormData();
  fd.set("token", token);
  return fd;
};
const stop = () => (runtime.value.backend as { guestEmailsStop: ReturnType<typeof vi.fn> }).guestEmailsStop;

describe("stopGuestEmailsAction", () => {
  beforeEach(() => {
    runtime.value = { ok: true, backend: { guestEmailsStop: vi.fn(async () => true) } };
  });

  it("turns the guest emails off for a known token", async () => {
    expect(await stopGuestEmailsAction("idle", form(TOKEN))).toBe("done");
    expect(stop()).toHaveBeenCalledWith(TOKEN);
  });

  it("says the link is not valid for an unknown or malformed token, with no call for a malformed one", async () => {
    stop().mockResolvedValueOnce(false);
    expect(await stopGuestEmailsAction("idle", form(TOKEN))).toBe("invalid");
    expect(await stopGuestEmailsAction("idle", form("nope"))).toBe("invalid");
    expect(stop()).toHaveBeenCalledTimes(1);
  });

  it("shows the error when the forms runtime is not configured or the door fails", async () => {
    runtime.value = { ok: false, missing: ["X"] };
    expect(await stopGuestEmailsAction("idle", form(TOKEN))).toBe("error");
    runtime.value = { ok: true, backend: { guestEmailsStop: vi.fn(async () => Promise.reject(new Error("down"))) } };
    expect(await stopGuestEmailsAction("idle", form(TOKEN))).toBe("error");
  });
});
