import { describe, expect, it } from "vitest";
import { siteSettings } from "@/content/seed";
import { llmsText } from "./llms";

const faqs = [
  { id: "1", question: "Can I come as a guest?", answer: "Yes. Your first two visits are free.", isPlaceholder: false },
  { id: "2", question: "Placeholder question?", answer: null, isPlaceholder: true },
];

describe("llmsText: the plain summary answer engines read at /llms.txt", () => {
  const text = llmsText(siteSettings, faqs, "https://example.test");

  it("starts with the club name and a one-line summary, as the llms.txt format asks", () => {
    expect(text.startsWith("# Pallikaranai Toastmasters Club\n\n> ")).toBe(true);
    expect(text).toMatch(/> Pallikaranai Toastmasters Club is a public speaking and leadership club in Pallikaranai, Chennai/);
  });

  it("gives when and where, from the settings", () => {
    expect(text).toContain("Every Sunday, 4:00 PM to 6:00 PM");
    expect(text).toContain("9-29, 5th Cross Street, Kamakoti Nagar, Pallikaranai, Chennai 600100");
    expect(text).toContain("Toastmasters International club number 28678120");
  });

  it("lists only answered questions, and links the key pages with full addresses", () => {
    expect(text).toContain("### Can I come as a guest?\nYes. Your first two visits are free.");
    expect(text).not.toContain("Placeholder question?");
    expect(text).toContain("- [Visit as a guest](https://example.test/visit)");
    expect(text).toContain("- [New to Toastmasters?](https://example.test/new-to-toastmasters)");
  });

  it("has no phone number or person's name: only the club's public facts", () => {
    expect(text).not.toMatch(/\+?91\d{10}|\d{5} \d{5}/);
    expect(text).not.toContain(siteSettings.contact.name);
  });
});
