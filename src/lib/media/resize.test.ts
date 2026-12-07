import { describe, expect, it } from "vitest";
import { FILE_MESSAGES, MEDIA_LIMITS, checkPdfBytes, checkPhotoFile, formatBytes, sniffType } from "./files";
import { fitWithin, resizePhoto, type CanvasLike, type ResizeDeps } from "./resize";

/**
 * GA4: the browser-side photo helper. A small canvas stand-in records what
 * would be drawn and encoded (vitest runs in Node without a canvas); the
 * real canvas path runs in the browser test e2e/admin-gallery.spec.ts.
 */

type Drawn = { width: number; height: number; type: string; quality: number | undefined };

function fakeDeps(opts: { width: number; height: number; encodes?: string[]; decodeFails?: boolean }) {
  const drawn: Drawn[] = [];
  const encodes = [...(opts.encodes ?? ["image/webp"])];
  const deps: ResizeDeps = {
    async decode() {
      if (opts.decodeFails) throw new Error("decode failed");
      return { width: opts.width, height: opts.height, close() {} };
    },
    canvas(width, height): CanvasLike {
      return {
        width,
        height,
        draw() {},
        async encode(type, quality) {
          // A browser that cannot write the asked type gives back a PNG instead.
          const got = encodes.shift() ?? "image/png";
          drawn.push({ width, height, type, quality });
          return new Blob([new Uint8Array(10)], { type: got === "same" ? type : got });
        },
      };
    },
  };
  return { deps, drawn };
}

const photo = (size: number, type = "image/jpeg") => ({ name: "p.jpg", type, size }) as File;

describe("fitWithin", () => {
  it("keeps small images as they are and scales the long edge down to the limit", () => {
    expect(fitWithin(800, 600, 2000)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(3000, 6000, 2000)).toEqual({ width: 1000, height: 2000 });
    expect(fitWithin(9000, 3, 2000)).toEqual({ width: 2000, height: 1 });
  });
});

describe("checkPhotoFile (GA4: refused before resizing)", () => {
  it("refuses a file that is not an image", () => {
    expect(checkPhotoFile({ type: "application/pdf", size: 100 })).toBe(FILE_MESSAGES.notImage);
    expect(checkPhotoFile({ type: "", size: 100 })).toBe(FILE_MESSAGES.notImage);
  });
  it("refuses a photo over 15 MB and an empty one", () => {
    expect(checkPhotoFile({ type: "image/jpeg", size: MEDIA_LIMITS.photoInputBytes + 1 })).toBe(FILE_MESSAGES.photoTooBig);
    expect(checkPhotoFile({ type: "image/jpeg", size: 0 })).toBe(FILE_MESSAGES.emptyFile);
  });
  it("lets a normal phone photo through", () => {
    expect(checkPhotoFile({ type: "image/jpeg", size: 6 * 1024 * 1024 })).toBeNull();
    expect(checkPhotoFile({ type: "image/heic", size: 3 * 1024 * 1024 })).toBeNull();
  });
});

describe("resizePhoto (GA4)", () => {
  it("makes a large photo at most 2000px on the long edge and re-encodes it as WebP at about 80%", async () => {
    const { deps, drawn } = fakeDeps({ width: 4032, height: 3024 });
    const r = await resizePhoto(photo(5_000_000), {}, deps);
    expect(r).toMatchObject({ ok: true, width: 2000, height: 1500, contentType: "image/webp" });
    expect(drawn).toEqual([{ width: 2000, height: 1500, type: "image/webp", quality: 0.8 }]);
  });

  it("re-encodes even a small photo, so its EXIF and GPS data are not kept", async () => {
    const { deps, drawn } = fakeDeps({ width: 640, height: 480 });
    const r = await resizePhoto(photo(200_000), {}, deps);
    expect(r).toMatchObject({ ok: true, width: 640, height: 480 });
    expect(drawn).toHaveLength(1);
  });

  it("falls back to JPEG when the browser cannot write WebP", async () => {
    const { deps, drawn } = fakeDeps({ width: 3000, height: 2000, encodes: ["image/png", "image/jpeg"] });
    const r = await resizePhoto(photo(4_000_000), {}, deps);
    expect(r).toMatchObject({ ok: true, contentType: "image/jpeg", width: 2000, height: 1333 });
    expect(drawn.map((d) => d.type)).toEqual(["image/webp", "image/jpeg"]);
  });

  it("explains when the browser can write neither", async () => {
    const { deps } = fakeDeps({ width: 3000, height: 2000, encodes: ["image/png", "image/png"] });
    expect(await resizePhoto(photo(4_000_000), {}, deps)).toEqual({ ok: false, message: FILE_MESSAGES.cannotShrink });
  });

  it("refuses non-images and oversize files before decoding anything", async () => {
    const { deps, drawn } = fakeDeps({ width: 10, height: 10 });
    expect(await resizePhoto(photo(100, "text/plain"), {}, deps)).toEqual({ ok: false, message: FILE_MESSAGES.notImage });
    expect(await resizePhoto(photo(16 * 1024 * 1024), {}, deps)).toEqual({ ok: false, message: FILE_MESSAGES.photoTooBig });
    expect(drawn).toEqual([]);
  });

  it("explains a photo the browser cannot open", async () => {
    const { deps } = fakeDeps({ width: 10, height: 10, decodeFails: true });
    expect(await resizePhoto(photo(100), {}, deps)).toEqual({ ok: false, message: FILE_MESSAGES.cannotOpen });
  });

  it("uses a smaller edge for covers", async () => {
    const { deps } = fakeDeps({ width: 3000, height: 4000 });
    expect(await resizePhoto(photo(100), { maxEdge: 1200 }, deps)).toMatchObject({ ok: true, width: 900, height: 1200 });
  });
});

describe("file checks on the stored bytes", () => {
  const pdf = new TextEncoder().encode("%PDF-1.4\n");
  it("knows a PDF, WebP, JPEG and PNG by their first bytes", () => {
    expect(sniffType(pdf)).toBe("application/pdf");
    expect(sniffType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]))).toBe("image/webp");
    expect(sniffType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffType(new TextEncoder().encode("<html>"))).toBeNull();
  });
  it("GA5: refuses a file that does not start with %PDF, and a PDF over 10 MB", () => {
    expect(checkPdfBytes(1000, new TextEncoder().encode("PK\u0003\u0004"))).toBe(FILE_MESSAGES.notPdf);
    expect(checkPdfBytes(MEDIA_LIMITS.pdfBytes + 1, pdf)).toBe(FILE_MESSAGES.pdfTooBig);
    expect(checkPdfBytes(0, pdf)).toBe(FILE_MESSAGES.emptyFile);
    expect(checkPdfBytes(1000, pdf)).toBeNull();
  });
  it("writes sizes in plain words", () => {
    expect(formatBytes(2_500_000)).toBe("2.4 MB");
    expect(formatBytes(340 * 1024)).toBe("340 KB");
  });
});
