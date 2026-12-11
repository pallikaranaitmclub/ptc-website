import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FakeFormsBackend, FakeStore } from "./fake";
import { ROLE_BOARD_SEED } from "./fake-roles";
import { fakeSeed } from "./fake-seed";

/** The role board rows every fake database starts with (local runs and browser tests). */
describe("fake seed: role board", () => {
  const backend = (seed = fakeSeed(undefined)) => new FakeFormsBackend({ store: new FakeStore(null, seed), gateSecret: "x" });

  it("meeting #104 has its T360 roles: open, a consenting member's site name, Booked without a name", async () => {
    const rows = await backend().publicMeetingRoles(ROLE_BOARD_SEED.meetingNumber);
    const byName = Object.fromEntries(rows.map((r) => [r.role_name, [r.status, r.display_name]]));
    expect(byName["Toastmaster of the Day"]).toEqual(["booked", ROLE_BOARD_SEED.shown.name]);
    expect(byName["General Evaluator"]).toEqual(["open", null]);
    expect(byName["Prepared Speaker 1"]).toEqual(["booked", null]);
    expect(byName["Table Topics Master"]).toEqual(["booked", null]);
    expect(byName["Table Topics Speaker 1"]).toEqual(["booked", null]);
    expect(byName["Table Topics Speaker 2"]).toEqual(["open", null]);
    expect(new Set(rows.map((r) => r.agenda_url))).toEqual(new Set([ROLE_BOARD_SEED.agendaUrl]));
    expect(new Set(rows.map((r) => r.last_synced_at))).toEqual(new Set([ROLE_BOARD_SEED.lastGoodSync]));
    const text = JSON.stringify(rows);
    for (const name of [...ROLE_BOARD_SEED.t360Names, ROLE_BOARD_SEED.hidden.name]) expect(text).not.toContain(name);
  });

  it("the celebration meeting (#100) has no T360 meeting yet, so no roles", async () => {
    expect(await backend().publicMeetingRoles(100)).toEqual([]);
  });

  it("rows from a seed file are added beside the role board's rows", () => {
    const extra = { id: "7b0a2d00-0000-4000-8000-000000009999", full_name: "Extra Person Test", bio: null, photo_path: null, phone: null, email: null, consent_profile: true, consent_photo: false, consent_phone: false, consent_email: false };
    const dir = mkdtempSync(join(tmpdir(), "ptc-roles-"));
    const file = join(dir, "seed.json");
    writeFileSync(file, JSON.stringify({ people: [extra], t360_sync_runs: [{ id: 9, ran_at: "2026-12-02T05:20:00.000Z", outcome: "ok", meetings: 0, roles: 0, error_code: null }] }));
    try {
      const seed = fakeSeed(file);
      expect(seed.people?.map((p) => p.full_name)).toEqual([ROLE_BOARD_SEED.shown.name, ROLE_BOARD_SEED.hidden.name, "Extra Person Test"]);
      expect(seed.t360_sync_runs?.map((r) => r.id)).toEqual([1, 2, 3, 9]);
      expect(seed.t360_meetings?.length).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
