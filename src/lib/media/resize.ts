import { FILE_MESSAGES, MEDIA_LIMITS, checkPhotoFile } from "./files";

/**
 * Makes a photo smaller in the browser before it is uploaded: at most
 * 2000px on the long edge, re-encoded as WebP (or JPEG where the browser
 * cannot write WebP) at about 80% quality. Drawing onto a canvas and encoding
 * again keeps only the pixels, so EXIF data such as GPS location and camera
 * details is not uploaded. createImageBitmap applies the photo's rotation
 * (imageOrientation "from-image" is the default).
 * https://developer.mozilla.org/docs/Web/API/Window/createImageBitmap
 * https://developer.mozilla.org/docs/Web/API/HTMLCanvasElement/toBlob
 */

export type DecodedImage = { width: number; height: number; close?: () => void };

export type CanvasLike = {
  width: number;
  height: number;
  draw(image: DecodedImage): void;
  /** May give back another type (usually PNG) when the browser cannot write the one asked for. */
  encode(type: string, quality: number): Promise<Blob | null>;
};

export type ResizeDeps = {
  decode(file: Blob): Promise<DecodedImage>;
  canvas(width: number, height: number): CanvasLike;
};

export type ResizeResult = { ok: true; blob: Blob; width: number; height: number; contentType: "image/webp" | "image/jpeg" } | { ok: false; message: string };

/** The size that fits within maxEdge on the long side, never larger than the original. */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The browser's own decoder and canvas. */
export function browserDeps(): ResizeDeps {
  return {
    decode: (file) => createImageBitmap(file) as Promise<DecodedImage>,
    canvas(width, height) {
      const el = document.createElement("canvas");
      el.width = width;
      el.height = height;
      return {
        width,
        height,
        draw(image) {
          const ctx = el.getContext("2d");
          if (!ctx) throw new Error("no 2d context");
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(image as unknown as CanvasImageSource, 0, 0, width, height);
        },
        encode: (type, quality) => new Promise((resolve) => el.toBlob(resolve, type, quality)),
      };
    },
  };
}

export async function resizePhoto(
  file: File,
  options: { maxEdge?: number; quality?: number } = {},
  deps: ResizeDeps = browserDeps(),
): Promise<ResizeResult> {
  const refused = checkPhotoFile(file);
  if (refused) return { ok: false, message: refused };
  const maxEdge = options.maxEdge ?? MEDIA_LIMITS.photoMaxEdge;
  const quality = options.quality ?? MEDIA_LIMITS.quality;

  let image: DecodedImage;
  try {
    image = await deps.decode(file);
  } catch {
    return { ok: false, message: FILE_MESSAGES.cannotOpen };
  }
  try {
    if (!(image.width > 0 && image.height > 0)) return { ok: false, message: FILE_MESSAGES.cannotOpen };
    const size = fitWithin(image.width, image.height, maxEdge);
    const canvas = deps.canvas(size.width, size.height);
    canvas.draw(image);
    for (const type of ["image/webp", "image/jpeg"] as const) {
      const blob = await canvas.encode(type, quality);
      if (blob && blob.type === type && blob.size > 0) return { ok: true, blob, ...size, contentType: type };
    }
    return { ok: false, message: FILE_MESSAGES.cannotShrink };
  } catch {
    return { ok: false, message: FILE_MESSAGES.cannotShrink };
  } finally {
    image.close?.();
  }
}
