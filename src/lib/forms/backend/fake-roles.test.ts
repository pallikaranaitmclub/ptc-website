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

  function withSeedFile(content: unknown, check: (seed: ReturnType<typeof fakeSeed>) => void) {
    const dir = mkdtempSync(join(tmpdir(), "ptc-roles-"));
    const file = join(dir, "seed.json");
    writeFileSync(file, JSON.stringify(content));
    try {
      check(fakeSeed(file));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("people from a seed file are added beside the role board's people, and a file with no role tables keeps the role board's rows", () => {
    const extra = { id: "7b0a2d00-0000-4000-8000-000000009999", full_name: "Extra Person Test", bio: null, photo_path: null, phone: null, email: null, consent_profile: true, consent_photo: false, consent_phone: false, consent_email: false };
    withSeedFile({ people: [extra] }, (seed) => {
      expect(seed.people?.map((p) => p.full_name)).toEqual([ROLE_BOARD_SEED.shown.name, ROLE_BOARD_SEED.hidden.name, "Extra Person Test"]);
      expect(seed.t360_sync_runs?.map((r) => r.id)).toEqual([1, 2, 3]);
      expect(seed.t360_meetings?.length).toBe(2);
      expect(seed.meeting_roles?.length).toBe(14);
    });
  });

  it("a seed file with its own T360 rows (like the admin seed) ends with only its own rows, never the defaults beside them", () => {
    const own = {
      t360_meetings: [{ t360_meeting_id: "7360e2e0-0000-4000-8000-000000000104", meeting_date: "2026-12-06", t360_number: 104, start_time: null, end_time: null, agenda_url: null }],
      meeting_roles: [{ id: "7360e2e1-0000-4000-8000-000000000001", t360_role_id: "7360e2e2-0000-4000-8000-000000000001", t360_meeting_id: "7360e2e0-0000-4000-8000-000000000104", role_name: "Timer", classification: null, status: "open", t360_name: null, person_id: null }],
      t360_sync_runs: [{ id: 9, ran_at: "2026-12-02T05:20:00.000Z", outcome: "ok", meetings: 1, roles: 1, error_code: null }],
    };
    withSeedFile(own, (seed) => {
      expect(seed.t360_meetings).toEqual(own.t360_meetings);
      expect(seed.meeting_roles).toEqual(own.meeting_roles);
      expect(seed.t360_sync_runs).toEqual(own.t360_sync_runs);
    });
    // one role table in the file replaces all three, so no default role points at a meeting the file left out
    withSeedFile({ t360_sync_runs: own.t360_sync_runs }, (seed) => {
      expect(seed.t360_sync_runs).toEqual(own.t360_sync_runs);
      expect(seed.t360_meetings).toEqual([]);
      expect(seed.meeting_roles).toEqual([]);
    });
  });
});
