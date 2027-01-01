import { expect, it, vi } from "vitest";
import type { AdminData } from "@/lib/admin/types";
import { getWinnersFlyer } from "./winners-load";
import { winnersCaption } from "./winners";

const reader = {
  publicAwards: async () => [
    { id: "a1", person_id: "p1", full_name: "Asha Shown", category: "meeting_award", title: "Best Speaker", awarded_on: "2027-01-03", meeting_number: 107 },
    { id: "a9", person_id: "p1", full_name: "Asha Shown", category: "meeting_award", title: "Best Speaker", awarded_on: "2026-12-27", meeting_number: 106 },
  ],
  publicMeetingRecap: async () => ({
    number: 107,
    starts_at: "2027-01-03T10:15:00Z",
    ended: true,
    winners: [
      { category: "best_speaker", display_name: null },
      { category: "best_evaluator", display_name: null },
    ],
  }),
};
let down = false;
vi.mock("@/lib/content/read", () => ({ readDoor: async (_what: string, read: (r: unknown) => Promise<unknown>) => (down ? null : read(reader)) }));
vi.mock("@/lib/content", () => ({ getSiteSettings: async () => ({ venue: { name: "Test School" }, club: { name: "Test Club" } }) }));

const meeting = { id: "m107", number: 107, startsAt: "2027-01-03T10:15:00Z", theme: null, venueOverride: null };
const data = {
  listAwards: async () => [
    { id: "a1", meetingId: "m107", title: "Best Speaker", personName: "Asha Shown" },
    { id: "a2", meetingId: "m107", title: "Best Smile", personName: "Hari Hidden" },
  ],
} as unknown as AdminData;

it("shows only this meeting's public names and says which awards are left out", async () => {
  const f = (await getWinnersFlyer(meeting, data))!;
  expect(f.winners).toEqual([{ title: "Best Speaker", name: "Asha Shown" }]);
  expect(f.gaps.map((g) => g.split(":")[0])).toEqual(["Best Evaluator", "Best Smile"]);
  expect(JSON.stringify(f) + winnersCaption(f)).not.toContain("Hari");
});

it("is null when the winners cannot be read", async () => {
  down = true;
  expect(await getWinnersFlyer(meeting, data)).toBeNull();
});
