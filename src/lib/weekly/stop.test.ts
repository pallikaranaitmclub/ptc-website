/**
 * The stop link of the weekly emails (spec scenario 5): only a POST with the
 * token turns the emails off, so a link scanner that opens the page changes
 * nothing. Invented names and example.com addresses only.
 */
import { describe, expect, it, vi } from "vitest";
import { FakeFormsBackend, FakeStore } from "@/lib/forms/backend/fake";
import { FakeMemberData } from "@/lib/members/fake-data";
import { isStopToken, stopWeeklyEmails } from "./stop";

const TOKEN = "3c".repeat(32);
const LOGIN = "c0000000-0000-4000-8000-0000000000e1";

function setup() {
  const store = new FakeStore(null, {
    people: [
      { id: "ravi", full_name: "Ravi Testmember", bio: null, photo_path: null, phone: null, email: "ravi.test@example.com", consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, kind: "member", auth_user_id: LOGIN },
    ],
    email_tokens: [{ person_id: "ravi", token: TOKEN }],
  });
  return { store, backend: new FakeFormsBackend({ store, gateSecret: "test-gate-secret-not-real" }) };
}

describe("the stop link", () => {
  it("knows a token by its shape: 64 lower-case hex characters", () => {
    expect(isStopToken(TOKEN)).toBe(true);
    expect(isStopToken(TOKEN.toUpperCase())).toBe(false);
    expect(isStopToken(`${TOKEN}0`)).toBe(false);
    expect(isStopToken(null)).toBe(false);
  });

  it("scenario 5: Ravi clicks Stop these emails; he is off, the change is audited, and My profile shows the switch off", async () => {
    const { store, backend } = setup();
    expect(await stopWeeklyEmails(TOKEN, backend)).toBe("done");
    expect(store.state.people[0].weekly_emails).toBe(false);
    expect(store.state.audit_log.at(-1)).toMatchObject({ actor: null, table_name: "people", row_id: "ravi", changed_columns: ["weekly_emails"] });
    expect(await new FakeMemberData(store, LOGIN).myWeeklyEmails()).toBe(false);
    expect(await stopWeeklyEmails(TOKEN, backend)).toBe("done");
    expect(store.state.audit_log).toHaveLength(1);
  });

  it("a malformed token never reaches the database; an unknown one is not valid", async () => {
    const { backend } = setup();
    const spy = vi.spyOn(backend, "weeklyEmailsStop");
    expect(await stopWeeklyEmails("x", backend)).toBe("invalid");
    expect(spy).not.toHaveBeenCalled();
    expect(await stopWeeklyEmails("f".repeat(64), backend)).toBe("invalid");
  });

  it("a database failure is an error, not a stop", async () => {
    const { backend } = setup();
    vi.spyOn(backend, "weeklyEmailsStop").mockRejectedValue(new Error("down"));
    expect(await stopWeeklyEmails(TOKEN, backend)).toBe("error");
    expect(await stopWeeklyEmails(TOKEN, null)).toBe("error");
  });
});
