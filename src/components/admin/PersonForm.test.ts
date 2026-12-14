import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Person } from "@/lib/admin/types";
import { FILE_MESSAGES } from "@/lib/media/files";

vi.mock("@/lib/admin/auth", () => ({ getAdminContextForAction: async () => ({ state: "signed_out" }) }));

import { PersonForm, chosenPhoto, photoProblem } from "./PersonForm";
import { FileField } from "./ui";

/** AC1 (spec "PTC person photo upload"): the person screen has a Photo section with Add, or the current photo with Replace and Remove. */

const person = (photoPath: string | null, consent = false, profile = consent): Person => ({
  id: "5e000000-0000-4000-8000-000000000001",
  fullName: "Invented Member Test",
  kind: "member",
  bio: null,
  phone: null,
  email: null,
  photoPath,
  consentProfile: profile,
  consentPhoto: consent,
  consentPhone: false,
  consentEmail: false,
  t360Name: null,
});
const action = async () => ({ status: "idle" as const, message: "", fieldErrors: {} });
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("AC1: the Photo section on the person screen", () => {
  it("without a photo: an Add photo file field for JPG, PNG or WebP", () => {
    const html = renderToStaticMarkup(createElement(PersonForm, { person: person(null), action, photoUrl: null }));
    expect(html).toMatch(/<h2 id="p-photo-title"[^>]*>Photo<\/h2>/);
    expect(text(html)).toContain("Add photo");
    expect(html).toMatch(/type="file"[^>]*accept="image\/jpeg,image\/png,image\/webp"|accept="image\/jpeg,image\/png,image\/webp"[^>]*type="file"/);
    expect(text(html)).not.toContain("Remove photo");
    expect(html).not.toContain("Photos are managed with the gallery");
  });

  it("with a photo: the current photo from its short-lived admin link, Replace and Remove", () => {
    const url = "/fake-media/sign/private-media/people/c0ffee00-0001.webp?token=t";
    const html = renderToStaticMarkup(createElement(PersonForm, { person: person("private-media/people/c0ffee00-0001.webp", false, true), action, photoUrl: url }));
    expect(html).toContain(`src="${url.replace(/&/g, "&amp;")}"`);
    expect(html).toContain('alt="Current photo of Invented Member Test"');
    expect(text(html)).toContain("Replace photo");
    expect(text(html)).toContain("Remove photo");
    expect(text(html)).toContain("Only admins can see this photo until you tick Show their photo.");
    expect(html).toContain('name="remove_photo"');
  });

  it("a public photo has no private note", () => {
    const html = renderToStaticMarkup(createElement(PersonForm, { person: person("public-media/people/c0ffee00-0001.webp", true), action, photoUrl: "/x" }));
    expect(text(html)).not.toContain("Only admins can see this photo");
  });

  it("adding a new person shows no Photo section (a photo is added on the person's own screen)", () => {
    const html = renderToStaticMarkup(createElement(PersonForm, { person: null, action }));
    expect(html).not.toContain('id="p-photo-title"');
  });

  it("keeps the consent switches and their wording", () => {
    const html = renderToStaticMarkup(createElement(PersonForm, { person: person(null), action, photoUrl: null }));
    expect(text(html)).toContain("Show their photo");
    expect(text(html)).toContain("Show this person on the website");
  });
});

describe("the photo field's checks and messages", () => {
  it("the progress line is always in the page (a live region), empty while nothing is happening", () => {
    const html = renderToStaticMarkup(createElement(PersonForm, { person: person(null), action, photoUrl: null }));
    expect(html).toMatch(/<p role="status"[^>]*><\/p>/);
  });

  it("an empty (0-byte) chosen file is not skipped: it gets the empty-file message", async () => {
    const fd = new FormData();
    fd.set("photo_file", new File([], "empty.jpg", { type: "image/jpeg" }));
    const file = chosenPhoto(fd.get("photo_file"));
    expect(file).not.toBeNull();
    expect(await photoProblem(file!)).toBe(FILE_MESSAGES.emptyFile);
  });

  it("no file chosen (the browser sends an unnamed empty file) means no photo change", () => {
    const fd = new FormData();
    fd.set("photo_file", new File([], ""));
    expect(chosenPhoto(fd.get("photo_file"))).toBeNull();
    expect(chosenPhoto(null)).toBeNull();
    expect(chosenPhoto("text")).toBeNull();
  });

  it("FileField is shared from the admin ui blocks", () => {
    const html = renderToStaticMarkup(createElement(FileField, { id: "x", name: "x_file", accept: "application/pdf", label: "File", hint: "Hint", error: "Bad" }));
    expect(html).toContain('type="file"');
    expect(html).toContain('aria-describedby="x-hint x-error"');
  });
});
