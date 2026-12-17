import { beforeEach, describe, expect, it, vi } from "vitest";

/** The stop link's form (a POST): it calls weekly_emails_stop through the doors backend. */

const runtime = vi.hoisted(() => ({
  value: { ok: true, backend: { weeklyEmailsStop: vi.fn<(t: string | null) => Promise<boolean>>(async () => true) } } as Record<string, unknown>,
}));
vi.mock("@/lib/forms/runtime", () => ({ getFormsRuntime: () => runtime.value }));

import { stopEmailsAction } from "./actions";

const TOKEN = "ab".repeat(32);
const form = (token: string) => {
  const fd = new FormData();
  fd.set("token", token);
  return fd;
};
const stop = () => (runtime.value.backend as { weeklyEmailsStop: ReturnType<typeof vi.fn> }).weeklyEmailsStop;

describe("stopEmailsAction", () => {
  beforeEach(() => {
    runtime.value = { ok: true, backend: { weeklyEmailsStop: vi.fn(async () => true) } };
  });

  it("turns the emails off for a known token", async () => {
    expect(await stopEmailsAction("idle", form(TOKEN))).toBe("done");
    expect(stop()).toHaveBeenCalledWith(TOKEN);
  });

  it("says the link is not valid for an unknown or malformed token, with no call for a malformed one", async () => {
    stop().mockResolvedValueOnce(false);
    expect(await stopEmailsAction("idle", form(TOKEN))).toBe("invalid");
    expect(await stopEmailsAction("idle", form("not-a-token"))).toBe("invalid");
    expect(stop()).toHaveBeenCalledTimes(1);
  });

  it("shows the error when the forms runtime is not configured or the door fails", async () => {
    runtime.value = { ok: false, missing: ["X"] };
    expect(await stopEmailsAction("idle", form(TOKEN))).toBe("error");
    runtime.value = { ok: true, backend: { weeklyEmailsStop: vi.fn(async () => Promise.reject(new Error("down"))) } };
    expect(await stopEmailsAction("idle", form(TOKEN))).toBe("error");
  });
});
