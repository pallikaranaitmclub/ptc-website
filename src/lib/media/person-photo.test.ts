import { describe, expect, it } from "vitest";
import { FILE_MESSAGES, MEDIA_LIMITS, checkPersonPhotoFile } from "./files";
import { isUploadName, newUploadName } from "./paths";

/** Person photo upload (spec "PTC person photo upload"): AC2 in the browser, AC3 the server-made names. */

const MB = 1024 * 1024;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
const GIF = new TextEncoder().encode("GIF89a......");
const PDF = new TextEncoder().encode("%PDF-1.4 ....");

describe("AC2: only JPG, PNG and WebP up to 10 MB are accepted before resizing", () => {
  it("accepts JPG, PNG and WebP photos up to 10 MB", () => {
    expect(checkPersonPhotoFile({ type: "image/jpeg", size: 2 * MB }, JPEG)).toBeNull();
    expect(checkPersonPhotoFile({ type: "image/png", size: 10 * MB }, PNG)).toBeNull();
    expect(checkPersonPhotoFile({ type: "image/webp", size: 300 * 1024 }, WEBP)).toBeNull();
    expect(MEDIA_LIMITS.personPhotoInputBytes).toBe(10 * MB);
  });

  it("refuses any other kind of file with a clear message", () => {
    expect(checkPersonPhotoFile({ type: "image/gif", size: MB }, GIF)).toBe(FILE_MESSAGES.personPhotoType);
    expect(checkPersonPhotoFile({ type: "image/heic", size: MB }, new Uint8Array(12))).toBe(FILE_MESSAGES.personPhotoType);
    expect(checkPersonPhotoFile({ type: "application/pdf", size: MB }, PDF)).toBe(FILE_MESSAGES.personPhotoType);
    expect(checkPersonPhotoFile({ type: "", size: MB }, JPEG)).toBe(FILE_MESSAGES.personPhotoType);
    expect(FILE_MESSAGES.personPhotoType).toMatch(/JPG, PNG or WebP/);
  });

  it("refuses a file whose bytes are not what its type says (a renamed file)", () => {
    expect(checkPersonPhotoFile({ type: "image/jpeg", size: MB }, GIF)).toBe(FILE_MESSAGES.personPhotoType);
    expect(checkPersonPhotoFile({ type: "image/png", size: MB }, PDF)).toBe(FILE_MESSAGES.personPhotoType);
  });

  it("refuses a photo over 10 MB, and an empty file", () => {
    expect(checkPersonPhotoFile({ type: "image/jpeg", size: 10 * MB + 1 }, JPEG)).toBe(FILE_MESSAGES.personPhotoTooBig);
    expect(FILE_MESSAGES.personPhotoTooBig).toMatch(/10 MB/);
    expect(checkPersonPhotoFile({ type: "image/jpeg", size: 0 }, new Uint8Array())).toBe(FILE_MESSAGES.emptyFile);
  });

  it("shrinks to 800 px on the long side", () => {
    expect(MEDIA_LIMITS.personPhotoMaxEdge).toBe(800);
  });
});

describe("AC3: a person photo gets a server-made random name under people/", () => {
  it("makes people/<random>.webp or .jpg for the re-encoded types only, whatever group is sent", () => {
    expect(newUploadName("person_photo", 0, "image/webp", "c0ffee00-1234")).toBe("people/c0ffee00-1234.webp");
    expect(newUploadName("person_photo", 7, "image/jpeg", "c0ffee00-1234")).toBe("people/c0ffee00-1234.jpg");
    expect(newUploadName("person_photo", 0, "image/png", "c0ffee00-1234")).toBeNull();
    expect(newUploadName("person_photo", 0, "application/pdf", "c0ffee00-1234")).toBeNull();
    expect(newUploadName("person_photo", 0, "image/webp", "BAD NAME")).toBeNull();
  });

  it("recognises only such names", () => {
    expect(isUploadName("person_photo", 0, "people/c0ffee00-1234.webp")).toBe(true);
    expect(isUploadName("person_photo", 0, "people/c0ffee00-1234.jpg")).toBe(true);
    for (const bad of ["people/c0ffee00-1234.png", "people/short.webp", "photos/105/c0ffee00-1234.webp", "people/x/c0ffee00-1234.webp", "people/../c0ffee00-1234.webp"]) {
      expect(isUploadName("person_photo", 0, bad)).toBe(false);
    }
  });

  it("gallery and newsletter names still need their meeting or issue number", () => {
    expect(newUploadName("photo", 0, "image/webp", "c0ffee00-1234")).toBeNull();
    expect(isUploadName("photo", 105, "photos/105/c0ffee00-1234.webp")).toBe(true);
    expect(isUploadName("photo", 0, "photos/0/c0ffee00-1234.webp")).toBe(false);
  });
});
