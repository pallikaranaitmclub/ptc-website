import { describe, expect, it } from "vitest";
import { buildWinnersFlyer, winnersCaption, winnersHeadline, type WinnersInput } from "./winners";
import { renderWinners } from "./winners-image";

const INPUT: WinnersInput = {
  number: 107,
  startsAt: "2027-01-03T10:15:00Z",
  theme: "Small Steps",
  awards: [
    { title: "Best Smile", name: "Tara Test" },
    { title: "Best TAG Role Player", name: "Gita Test" },
    { title: "Best Prepared Speaker", name: "Asha Test" },
  ],
  hidden: ["Best Evaluator", "Best Evaluator"],
  venueName: "Test School",
  clubName: "Test Club",
  siteUrl: "https://club.example.com",
};

describe("buildWinnersFlyer", () => {
  it("lists winners in voting order, other awards last", () => {
    expect(buildWinnersFlyer(INPUT).winners.map((w) => w.title)).toEqual(["Best Prepared Speaker", "Best TAG Role Player", "Best Smile"]);
  });
  it("says once what is left out, without a name", () => {
    expect(buildWinnersFlyer(INPUT).gaps).toEqual(["Best Evaluator: a winner is left out. They are a guest, their name is not allowed on the website, or the award is a draft."]);
  });
  it("says when not all awards fit", () => {
    const f = buildWinnersFlyer({ ...INPUT, hidden: [], awards: Array.from({ length: 12 }, (_, i) => ({ title: `Award ${i}`, name: "Asha Test" })) });
    expect(f.winners).toHaveLength(10);
    expect(f.gaps).toEqual(["Only the first 10 of 12 awards fit on the flyer."]);
  });
});

it("the caption names the winners, the meeting and the free visit line", () => {
  const f = buildWinnersFlyer(INPUT);
  const text = winnersCaption(f);
  for (const part of ["Congratulations to our winners!", '*Meeting #107: "Small Steps"*', "Sunday, 3 January 2027", "Best Prepared Speaker: *Asha Test*", "Guest visits are free.", "https://club.example.com/visit"]) expect(text).toContain(part);
  expect(text).not.toMatch(/[—–]|first visit/i);
  expect(winnersHeadline({ winners: f.winners.slice(0, 1) })).toBe("Congratulations to our winner");
});

it("draws a PNG", async () => {
  const bytes = Buffer.from(await (await renderWinners(buildWinnersFlyer(INPUT))).arrayBuffer());
  expect(bytes.subarray(1, 4).toString()).toBe("PNG");
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1080, 1350]);
});
