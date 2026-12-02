import { describe, expect, it } from "vitest";
import type { PhotoDoorRow } from "@/lib/forms/backend/types";
import { albumsFrom, issueFromDoor, mediaUrl, monthYear, photoFromDoor } from "./gallery";
import type { Meeting } from "./types";

const SUPA = "https://example-project.supabase.co";

const meeting = (number: number, startsAt: string): Meeting => ({ number, kind: "regular", startsAt, endsAt: startsAt, theme: `Theme ${number}` });
const row = (id: string, number: number | null, path: string, alt: string | null = "Members on stage"): PhotoDoorRow => ({
  id,
  meeting_number: number,
  storage_path: path,
  caption: null,
  alt_text: alt,
  sort_order: 0,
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
