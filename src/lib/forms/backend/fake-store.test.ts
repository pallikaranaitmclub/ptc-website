import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";

vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs")>();
  return { ...real, writeFileSync: vi.fn(real.writeFileSync), renameSync: vi.fn(real.renameSync) };
});

import { FakeStore } from "./fake";

// The browser tests read the store file while the test server writes it. A
// reader must never see a half-written file, so the store writes a temporary
// file and renames it over the old one (a rename replaces the file in one step).
describe("FakeStore.persist", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("never writes the store file in place: it writes a temporary file, then renames it", () => {
    const dir = mkdtempSync(join(tmpdir(), "ptc-fake-store-"));
    dirs.push(dir);
    const file = join(dir, "store.json");
    vi.mocked(fs.writeFileSync).mockClear();
    const store = new FakeStore(file, { site_settings: [{ key: "venue.name", value: "Test Hall", is_public: true }] });
    store.state.site_settings[0].value = "Other Test Hall";
    store.persist();
    const written = vi.mocked(fs.writeFileSync).mock.calls.map((c) => String(c[0]));
    expect(written.length).toBeGreaterThan(0);
    expect(written).not.toContain(file);
    expect(vi.mocked(fs.renameSync)).toHaveBeenCalled();
    expect(JSON.parse(readFileSync(file, "utf8")).site_settings[0].value).toBe("Other Test Hall");
    expect(readdirSync(dir)).toEqual(["store.json"]);
    expect(existsSync(file)).toBe(true);
  });
});
