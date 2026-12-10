import { describe, expect, it } from "vitest";
import { siteSettings } from "@/content/seed";
import { organizationJsonLd, ORGANIZATION_ID, websiteJsonLd } from "./jsonld";

const ORIGIN = "https://example.test";
const withSocial = {
  ...siteSettings,
  social: { ...siteSettings.social, linkedin: "https://www.linkedin.com/company/test", instagram: "https://www.instagram.com/test/", facebook: null },
};

describe("organizationJsonLd: what search and answer engines read about the club", () => {
  const org = organizationJsonLd(withSocial, `${ORIGIN}/`);

  it("has a stable @id so events and the website can point to it", () => {
    expect(org["@id"]).toBe(`${ORIGIN}/#organization`);
    expect(ORGANIZATION_ID(ORIGIN)).toBe(org["@id"]);
  });

  it("names the club the ways people search for it and says what it is", () => {
    expect(org.alternateName).toEqual(expect.arrayContaining(["Toastmasters Pallikaranai", "PTC"]));
    expect(org.description).toMatch(/public speaking and leadership club in Pallikaranai, Chennai/);
    expect(org.knowsAbout).toEqual(expect.arrayContaining(["Public speaking", "Leadership"]));
  });

  it("gives a full Indian address with the state, and the nearby areas it serves", () => {
    expect(org.address).toMatchObject({ addressLocality: "Pallikaranai, Chennai", addressRegion: "Tamil Nadu", postalCode: "600100", addressCountry: "IN" });
    expect(org.areaServed.map((a: { name: string }) => a.name)).toEqual(expect.arrayContaining(["Chennai", "Pallikaranai", "Velachery", "Medavakkam"]));
  });

  it("links only the social pages that are set, and the Toastmasters club number", () => {
    expect(org.sameAs).toEqual(["https://www.instagram.com/test/", "https://www.linkedin.com/company/test"]);
    expect(organizationJsonLd(siteSettings, `${ORIGIN}/`).sameAs).toBeUndefined();
    expect(org.identifier).toEqual({ "@type": "PropertyValue", name: "Toastmasters club number", value: "28678120" });
  });

  it("keeps the only approved tagline", () => {
    expect(org.slogan).toBe("Where Leaders Are Made");
  });
});

describe("websiteJsonLd", () => {
  it("is the site, published by the club", () => {
    expect(websiteJsonLd(siteSettings, ORIGIN)).toEqual({
      "@context": "https://schema.org",
      "@type": "WebSite",
      "@id": `${ORIGIN}/#website`,
      name: "Pallikaranai Toastmasters Club",
      alternateName: "Toastmasters Pallikaranai",
      url: `${ORIGIN}/`,
      inLanguage: "en-IN",
      publisher: { "@id": `${ORIGIN}/#organization` },
    });
  });
});
