import { describe, expect, it, vi } from "vitest";
import type { MailMessage } from "@/lib/forms/mail";
import type { Flyer } from "./flyer";
import { runFlyerJob, type FlyerClaim } from "./job";

const FLYER: Flyer = {
  number: 107, theme: "Small Steps", date: "Sunday, 3 January 2027", time: "3:45 PM to 6:00 PM", venueName: "Test School", address: "", people: [], contact: null,
  clubName: "Test Club", visitUrl: "https://club.example.com/visit?m=107", gaps: [],
};

function setup(claim: FlyerClaim = { status: "send", to: "vpe@example.com", meetingId: "m-107", number: 107 }) {
  const sent: MailMessage[] = [];
  const store = { claim: vi.fn(async () => claim), mark: vi.fn(async () => {}) };
  const deps = {
    store,
    mail: { send: vi.fn(async (m: MailMessage) => void sent.push(m)) },
    from: "weekly@example.com" as string | null,
    siteUrl: "https://club.example.com",
    load: vi.fn(async (): Promise<Flyer | null> => FLYER),
    png: vi.fn(async () => Buffer.from("picture")),
    log: vi.fn(),
  };
  return { deps, store, sent };
}

describe("runFlyerJob", () => {
  it("emails the flyer with the picture attached and marks it sent", async () => {
    const { deps, store, sent } = setup();
    expect(await runFlyerJob(deps)).toBe("sent");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "vpe@example.com", attachments: [{ filename: "meeting-107-flyer.png", content: Buffer.from("picture").toString("base64") }] });
    expect(sent[0].text).toContain("https://club.example.com/admin/meetings/m-107/flyer");
    expect(store.mark).toHaveBeenCalledExactlyOnceWith(107, true, null);
    expect(JSON.stringify(deps.log.mock.calls)).not.toContain("@");
  });
  it.each(["off", "no_meeting", "already_sent"] as const)("sends nothing when the claim says %s", async (status) => {
    const { deps, sent } = setup({ status });
    expect(await runFlyerJob(deps)).toBe(status);
    expect(sent).toEqual([]);
  });
  it("does not claim when emails are not set up", async () => {
    const { deps, store } = setup();
    expect(await runFlyerJob({ ...deps, from: null })).toBe("not_configured");
    expect(store.claim).not.toHaveBeenCalled();
  });
  it("marks a failed read, picture or send with its code", async () => {
    for (const [part, code] of [
      [{ load: async () => null }, "flyer_unreadable"],
      [{ png: async () => Promise.reject(new Error("x")) }, "flyer_image"],
      [{ mail: { send: async () => Promise.reject(new Error("Resend answered 500")) } }, "resend_500"],
    ] as const) {
      const { deps, store } = setup();
      expect(await runFlyerJob({ ...deps, ...part })).toBe("failed");
      expect(store.mark).toHaveBeenCalledExactlyOnceWith(107, false, code);
    }
  });
  it("an email that left is never marked failed, even when marking breaks", async () => {
    const { deps, store } = setup();
    store.mark.mockRejectedValue(new Error("db"));
    await expect(runFlyerJob(deps)).rejects.toThrow("db");
    expect(store.mark).toHaveBeenCalledExactlyOnceWith(107, true, null);
  });
});
