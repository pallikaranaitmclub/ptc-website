import { describe, expect, it } from "vitest";
import { startsNavigation } from "./progress";

const HERE = "https://club.test/gallery?year=2025";
const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
const link = (href: string, extra: { target?: string; download?: boolean } = {}) => ({ href, target: extra.target ?? "", download: extra.download ?? false });

describe("startsNavigation (when the top loading bar starts)", () => {
  it("starts for a plain click on a link to another page on this site", () => {
    expect(startsNavigation(click, link("https://club.test/meetings"), HERE)).toBe(true);
    expect(startsNavigation(click, link("https://club.test/gallery?year=2024"), HERE)).toBe(true);
  });

  it("does not start for the page we are already on or a jump within it", () => {
    expect(startsNavigation(click, link(HERE), HERE)).toBe(false);
    expect(startsNavigation(click, link(`${HERE}#albums`), HERE)).toBe(false);
  });

  it("does not start for other sites, new tabs, downloads, or non-web links", () => {
    expect(startsNavigation(click, link("https://example.com/"), HERE)).toBe(false);
    expect(startsNavigation(click, link("https://club.test/meetings", { target: "_blank" }), HERE)).toBe(false);
    expect(startsNavigation(click, link("https://club.test/newsletter.pdf", { download: true }), HERE)).toBe(false);
    expect(startsNavigation(click, link("tel:+919000000000"), HERE)).toBe(false);
    expect(startsNavigation(click, link("mailto:someone.test@example.com"), HERE)).toBe(false);
  });

  it("does not start when a modifier key or another mouse button opens it elsewhere", () => {
    for (const k of ["metaKey", "ctrlKey", "shiftKey", "altKey"] as const) {
      expect(startsNavigation({ ...click, [k]: true }, link("https://club.test/meetings"), HERE)).toBe(false);
    }
    expect(startsNavigation({ ...click, button: 1 }, link("https://club.test/meetings"), HERE)).toBe(false);
  });
});
