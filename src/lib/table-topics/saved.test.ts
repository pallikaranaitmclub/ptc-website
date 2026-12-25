import { describe, expect, it } from "vitest";
import { FakeStore } from "@/lib/forms/backend/fake";
import { FakeMemberData } from "@/lib/members/fake-data";
import { cleanQuestion, groupByDate } from "./saved";

const person = (id: string, login: string) => ({
  id, full_name: `Person ${id}`, bio: null, photo_path: null, phone: null, email: null,
  consent_profile: false, consent_photo: false, consent_phone: false, consent_email: false, kind: "member" as const, auth_user_id: login,
});

describe("saved Table Topics questions", () => {
  it("tidies spaces and refuses blank, long or odd text", () => {
    expect(cleanQuestion("  What\n would  you do? ")).toBe("What would you do?");
    for (const bad of ["", "  \n", "x".repeat(301), "a\u202eb"]) expect(cleanQuestion(bad)).toBeNull();
    expect(cleanQuestion("x".repeat(300))).toHaveLength(300);
  });

  it("groups by date in the order given", () => {
    const q = (id: string, askedOn: string) => ({ id, question: id, askedOn, canRemove: false });
    expect(groupByDate([q("a", "2026-03-01"), q("b", "2026-03-01"), q("c", "2026-02-01")]).map((g) => [g.askedOn, g.items.length])).toEqual([
      ["2026-03-01", 2],
      ["2026-02-01", 1],
    ]);
  });

  it("the fake store follows the database: own only, admins any, no repeats", async () => {
    const store = new FakeStore();
    store.state.people.push(person("p1", "u1"), person("p2", "u2"));
    const now = () => new Date("2026-03-01T20:00:00Z");
    const [a, b, nobody] = ["u1", "u2", "u3"].map((u) => new FakeMemberData(store, u, now));
    await a.addTableTopicsQuestion("What is courage?");
    await expect(b.addTableTopicsQuestion("what is COURAGE?")).rejects.toMatchObject({ code: "already_saved" });
    await expect(nobody.addTableTopicsQuestion("Hello?")).rejects.toMatchObject({ code: "not_linked" });
    expect(await nobody.tableTopicsQuestions()).toEqual([]);
    const [seen] = await b.tableTopicsQuestions();
    expect(seen).toMatchObject({ question: "What is courage?", askedOn: "2026-03-02", canRemove: false });
    await b.removeTableTopicsQuestion(seen.id);
    expect(await b.tableTopicsQuestions()).toHaveLength(1);
    store.state.admin_users.push({ user_id: "u2" } as (typeof store.state.admin_users)[number]);
    await b.removeTableTopicsQuestion(seen.id);
    expect(await a.tableTopicsQuestions()).toEqual([]);
  });
});
