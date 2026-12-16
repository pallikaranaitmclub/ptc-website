import { describe, expect, it, vi } from "vitest";
import { MESSAGES } from "../fields";
import { fromDoorError } from "../pipeline";
import { DOOR_TIMEOUT_MS, SupabaseFormsBackend } from "./supabase";
import { isDoorError } from "./types";

const URL_ = "https://example.supabase.co";
const ANON = "test-anon-key-not-real";

const contactArgs = {
  p_gate_secret: "test-gate-secret-not-real",
  p_ip_hash: "0".repeat(64),
  p_full_name: "Ravi Test",
  p_email: "ravi@example.com",
  p_phone: null,
  p_message: "Hello",
  p_consent: true,
};

/** A fetch that never answers until its signal aborts, like a database that hangs. */
function hangingFetch() {
  return vi.fn(
    (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) return; // without a signal it would hang for ever
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
  );
}

describe("PostgREST timeout (round 1, fix 3)", () => {
  it("is 8 seconds by default and every call carries an abort signal", async () => {
    expect(DOOR_TIMEOUT_MS).toBe(8000);
    const fetchImpl = vi.fn(async (...args: Parameters<typeof fetch>) => (args.length > 0 ? Response.json("new-id") : Response.error()));
    const backend = new SupabaseFormsBackend(URL_, ANON, { fetch: fetchImpl as unknown as typeof fetch });
    await expect(backend.submitContactMessage(contactArgs)).resolves.toBe("new-id");
    const init = fetchImpl.mock.calls[0][1];
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("a slow database times out and the visitor sees only the generic message", async () => {
    const fetchImpl = hangingFetch();
    const backend = new SupabaseFormsBackend(URL_, ANON, { fetch: fetchImpl as unknown as typeof fetch, timeoutMs: 50 });
    const started = Date.now();
    const error = await backend.submitContactMessage(contactArgs).then(
      () => null,
      (e: unknown) => e,
    );
    expect(Date.now() - started).toBeLessThan(2000);
    expect(isDoorError(error)).toBe(true);
    expect(isDoorError(error) && [error.code, error.reason]).toEqual(["UNKNOWN", "timeout"]);

    const logs: string[] = [];
    const result = fromDoorError("contact_message", error, [] as const, {}, (_l, event, fields) => logs.push(JSON.stringify({ event, ...fields })));
    expect(result).toEqual({ status: "error", message: MESSAGES.generic, fieldErrors: {} });
    expect(logs.join()).toContain('"reason":"timeout"');
  });
});

describe("public_meeting_roles (role board)", () => {
  it("calls the read door by name with the meeting number as p_number and returns its rows", async () => {
    const rows = [
      {
        role_name: "Timer",
        classification: null,
        status: "open",
        display_name: null,
        agenda_url: null,
        last_synced_at: "2026-12-02T02:30:00+00:00",
      },
    ];
    const fetchImpl = vi.fn(async () => Response.json(rows));
    const backend = new SupabaseFormsBackend(URL_, ANON, { fetch: fetchImpl as unknown as typeof fetch });
    await expect(backend.publicMeetingRoles(104)).resolves.toEqual(rows);
    const [input, init] = fetchImpl.mock.calls[0] as unknown as [RequestInfo | URL, RequestInit];
    expect(String(input)).toBe(`${URL_}/rest/v1/rpc/public_meeting_roles`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ p_number: 104 });
  });

  it("an empty answer is no rows", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    const backend = new SupabaseFormsBackend(URL_, ANON, { fetch: fetchImpl as unknown as typeof fetch });
    await expect(backend.publicMeetingRoles(104)).resolves.toEqual([]);
  });

  it("a failed read is a DoorError", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ code: "42883", message: "function does not exist" }, { status: 404 }));
    const backend = new SupabaseFormsBackend(URL_, ANON, { fetch: fetchImpl as unknown as typeof fetch });
    const error = await backend.publicMeetingRoles(104).then(
      () => null,
      (e: unknown) => e,
    );
    expect(isDoorError(error)).toBe(true);
  });
});

describe("public_meeting_agenda (meeting agenda)", () => {
  it("calls the read door by name with p_number; null (not a website-booked meeting) is null", async () => {
    const door = { number: 106, title: "Meeting #106", theme: null, starts_at: "2027-03-07T10:15:00+00:00", ends_at: null, plan: null, slots: [] };
    const fetchImpl = vi.fn(async () => Response.json(door));
    const backend = new SupabaseFormsBackend(URL_, ANON, { fetch: fetchImpl as unknown as typeof fetch });
    await expect(backend.publicMeetingAgenda(106)).resolves.toEqual(door);
    const [input, init] = fetchImpl.mock.calls[0] as unknown as [RequestInfo | URL, RequestInit];
    expect(String(input)).toBe(`${URL_}/rest/v1/rpc/public_meeting_agenda`);
    expect(JSON.parse(String(init.body))).toEqual({ p_number: 106 });
    const none = new SupabaseFormsBackend(URL_, ANON, { fetch: vi.fn(async () => Response.json(null)) as unknown as typeof fetch });
    await expect(none.publicMeetingAgenda(105)).resolves.toBeNull();
  });
});
