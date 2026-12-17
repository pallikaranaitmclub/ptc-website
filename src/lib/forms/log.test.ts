import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formLog, redact } from "./log";

describe("log redaction (F8)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keeps only safe keys", () => {
    expect(
      redact({ form: "contact_message", code: "PT429", full_name: "Kavya Test", phone: "+91 90000 00001", message: "hi", ip: "1.2.3.4" }),
    ).toEqual({ form: "contact_message", code: "PT429" });
  });

  it("drops personal data even under a safe key", () => {
    expect(
      redact({
        reason: "kavya@example.com",
        detail: "+91 90000 00001",
        status: "203.0.113.7",
        step: "2001:db8::1",
        code: "x".repeat(200),
      }),
    ).toEqual({});
  });

  it("keeps the weekly job's outcome, message kind and counts", () => {
    expect(redact({ outcome: "some_failed", kind: "roles_open", sent: 2, failed: 1, email: "kavya@example.com" })).toEqual({
      outcome: "some_failed",
      kind: "roles_open",
      sent: 2,
      failed: 1,
    });
  });

  it("writes nothing personal to the console", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    formLog("info", "saved", { form: "guest_registration", full_name: "Kavya Test", ip: "203.0.113.7", reason: "a@b.co" });
    const line = String(spy.mock.calls[0]?.[0]);
    expect(line).toContain("guest_registration");
    expect(line).not.toMatch(/Kavya|203\.0\.113\.7|a@b\.co/);
  });
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe("no console logging in form server code (F8)", () => {
  const root = join(process.cwd(), "src");
  const serverFiles = [
    ...files(join(root, "app")).filter((f) => /actions\.ts$|route\.ts$/.test(f)),
    ...files(join(root, "lib/forms")).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith("log.ts")),
  ];

  it("finds the action files", () => {
    expect(serverFiles.some((f) => f.endsWith(join("visit", "actions.ts")))).toBe(true);
    expect(serverFiles.some((f) => f.endsWith(join("contact", "actions.ts")))).toBe(true);
  });

  it.each(serverFiles.map((f) => [f.slice(root.length + 1), f]))("%s has no console calls", (_name, file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(/console\.(log|info|warn|error|debug)/);
  });
});
