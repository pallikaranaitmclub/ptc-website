import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { siteSettings } from "@/content/seed";
import { LeaderMessages } from "./LeaderMessages";
import { PresidentMessage } from "./PresidentMessage";
import { portraitClass } from "./styles";
import { TestimonialCaption } from "./TestimonialCaption";

/**
 * AC9 (spec "PTC person photo upload"): a person's round photo is cropped a
 * little above the middle, so a portrait keeps the face. One class for every
 * round person photo: ExCom card, President's message, leader messages and
 * testimonial bylines.
 */

const PHOTO = "public-media/people/c0ffee00-0001.webp";

describe("AC9: round person photos keep the face", () => {
  // the fake storage gives public files an address without a Supabase URL
  beforeEach(() => vi.stubEnv("PTC_BACKEND", "fake"));
  afterEach(() => vi.unstubAllEnvs());

  it("the shared portrait class centres the crop at 50% across and 30% down", () => {
    expect(portraitClass).toContain("rounded-full");
    expect(portraitClass).toContain("object-cover");
    expect(portraitClass).toContain("object-[50%_30%]");
  });

  it("testimonial bylines and leader messages use it", () => {
    const caption = renderToStaticMarkup(createElement(TestimonialCaption, { item: { name: "Invented Speaker Test", quote: "Words", photoPath: PHOTO } }));
    expect(caption).toContain("object-[50%_30%]");
    const leaders = renderToStaticMarkup(createElement(LeaderMessages, { messages: [{ name: "Invented Leader Test", role: "Area Director", message: "Hello", photoPath: PHOTO }] }));
    expect(leaders).toContain("object-[50%_30%]");
  });

  it("the President's portrait uses it", () => {
    const settings = { ...siteSettings, president: { name: "Invented President Test", message: "Welcome" } };
    const html = renderToStaticMarkup(createElement(PresidentMessage, { settings, portrait: { photoPath: PHOTO, alt: "Invented President Test" } }));
    const img = /<img[^>]*data-testid="president-photo"[^>]*>/.exec(html)?.[0] ?? "";
    expect(img).toContain("object-[50%_30%]");
  });

  it("the ExCom card uses it (an async server page, so its source is checked)", () => {
    const source = readFileSync("src/app/excom/page.tsx", "utf8");
    expect(source).toContain("portraitClass");
    expect(source).not.toMatch(/rounded-full object-cover"/);
  });
});
