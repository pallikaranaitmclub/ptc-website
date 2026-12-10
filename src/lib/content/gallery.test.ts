import { describe, expect, it } from "vitest";
import type { PhotoDoorRow, PhotoKind } from "@/lib/forms/backend/types";
import { PHOTO_GROUPS, albumsFrom, beforeCharterFrom, groupByKind, issueFromDoor, mediaUrl, monthYear, photoFromDoor, recapPhotos } from "./gallery";
import type { Meeting } from "./types";

const SUPA = "https://example-project.supabase.co";

const meeting = (number: number, startsAt: string): Meeting => ({ number, kind: "regular", startsAt, endsAt: startsAt, theme: `Theme ${number}` });
const row = (id: string, number: number | null, path: string, alt: string | null = "Members on stage", kind: PhotoKind = "moment"): PhotoDoorRow => ({
  id,
  meeting_number: number,
  storage_path: path,
  caption: null,
  alt_text: alt,
  sort_order: 0,
  kind,
});

describe("mediaUrl", () => {
  it("gives the Supabase public address for public-media and nothing for private files", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = SUPA;
    expect(mediaUrl("public-media/photos/105/a.webp", false)).toBe(`${SUPA}/storage/v1/object/public/public-media/photos/105/a.webp`);
    expect(mediaUrl("private-media/photos/105/a.webp", false)).toBeNull();
    expect(mediaUrl("public-media/../private-media/a.webp", false)).toBeNull();
    expect(mediaUrl(null, false)).toBeNull();
  });
  it("points at the fake storage in tests", () => {
    expect(mediaUrl("public-media/photos/105/a b.webp", true)).toBe("/fake-media/public/public-media/photos/105/a%20b.webp");
  });
});

describe("albumsFrom (G1)", () => {
  it("groups photos by meeting, newest meeting first, with a cover and a count", () => {
    const albums = albumsFrom(
      [row("1", 104, "public-media/p/1.webp"), row("2", 105, "public-media/p/2.webp"), row("3", 104, "public-media/p/3.webp"), row("4", null, "public-media/p/4.webp")],
      [meeting(104, "2026-11-22T10:30:00Z"), meeting(105, "2026-11-29T10:30:00Z"), meeting(106, "2026-12-06T10:30:00Z")],
      true,
    );
    expect(albums.map((a) => [a.number, a.count, a.cover.id])).toEqual([
      [105, 1, "2"],
      [104, 2, "1"],
    ]);
  });
  it("leaves out photos of meetings that are not published, and any path outside public-media", () => {
    expect(albumsFrom([row("1", 99, "public-media/p/1.webp"), row("2", 104, "private-media/p/2.webp")], [meeting(104, "2026-11-22T10:30:00Z")], true)).toEqual([]);
  });
  it("every photo has alt text", () => {
    expect(photoFromDoor(row("1", 104, "public-media/p/1.webp", null), true)?.alt).toBe("Photo from Meeting #104 of Pallikaranai Toastmasters Club");
    expect(photoFromDoor(row("1", null, "public-media/p/1.webp", "  "), true)?.alt).toBe("Photo from a Pallikaranai Toastmasters Club meeting");
  });
});

describe("beforeCharterFrom", () => {
  it("keeps only public photos of no meeting, in door order", () => {
    const photos = beforeCharterFrom(
      [row("a", null, "public-media/photos/before-charter/a.webp"), row("b", 104, "public-media/p/b.webp"), row("c", null, "private-media/p/c.webp"), row("d", null, "public-media/photos/before-charter/d.webp", null)],
      true,
    );
    expect(photos.map((p) => p.id)).toEqual(["a", "d"]);
    expect(photos[1].alt.trim()).not.toBe("");
  });
});

describe("photo kinds", () => {
  const rows = [
    row("m1", 105, "public-media/p/m1.webp", "Moment one", "moment"),
    row("w1", 105, "public-media/p/w1.webp", "Winner one", "winner"),
    row("g1", 105, "public-media/p/g1.webp", "Group one", "group"),
    row("p1", 105, "public-media/p/p1.webp", "The poster", "poster"),
    row("m2", 105, "public-media/p/m2.webp", "Moment two", "moment"),
    row("g2", 105, "public-media/p/g2.webp", "Group two", "group"),
  ];
  const photos = rows.map((r) => photoFromDoor(r, true)!);

  it("a photo keeps its kind", () => {
    expect(photos.map((p) => p.kind)).toEqual(["moment", "winner", "group", "poster", "moment", "group"]);
  });

  it("groups an album as Poster, Group photos, Winners, Moments, keeping the order inside each group and hiding empty groups", () => {
    expect(PHOTO_GROUPS.map((g) => g.title)).toEqual(["Poster", "Group photos", "Winners", "Moments"]);
    expect(groupByKind(photos).map((g) => [g.title, g.photos.map((p) => p.id)])).toEqual([
      ["Poster", ["p1"]],
      ["Group photos", ["g1", "g2"]],
      ["Winners", ["w1"]],
      ["Moments", ["m1", "m2"]],
    ]);
    expect(groupByKind(photos.filter((p) => p.kind === "moment")).map((g) => g.title)).toEqual(["Moments"]);
    expect(groupByKind([])).toEqual([]);
  });

  it("splits a recap's photos, numbered as the album viewer numbers them", () => {
    const recap = recapPhotos(photos);
    expect(recap.poster).toMatchObject({ id: "p1", viewerIndex: 1 });
    expect(recap.groups.map((p) => [p.id, p.viewerIndex])).toEqual([["g1", 2], ["g2", 3]]);
    expect(recap.winners.map((p) => [p.id, p.viewerIndex])).toEqual([["w1", 4]]);
    expect(recap.moments.map((p) => [p.id, p.viewerIndex])).toEqual([["m1", 5], ["m2", 6]]);
    expect(recapPhotos([])).toEqual({ poster: null, groups: [], winners: [], moments: [] });
  });

  it("an album's cover is a group photo when there is one, else its first photo", () => {
    const meetings = [meeting(105, "2026-11-29T10:30:00Z")];
    expect(albumsFrom(rows, meetings, true)[0].cover.id).toBe("g1");
    expect(albumsFrom([rows[0], rows[3]], meetings, true)[0].cover.id).toBe("p1");
  });
});

describe("newsletters (G2)", () => {
  it("lists an issue only with a public PDF", () => {
    const base = { id: "n", issue_number: 3, title: "The Pallikaranai Pulse", published_on: "2026-11-01" };
    expect(issueFromDoor({ ...base, pdf_path: "public-media/newsletters/3/a.pdf", cover_path: null }, true)).toMatchObject({
      pdfUrl: "/fake-media/public/public-media/newsletters/3/a.pdf",
      coverUrl: null,
    });
    expect(issueFromDoor({ ...base, pdf_path: null, cover_path: "public-media/newsletters/3/c.webp" }, true)).toBeNull();
  });
  it("shows the month and year", () => {
    expect(monthYear("2026-11-01")).toBe("November 2026");
    expect(monthYear(null)).toBeNull();
  });
});
