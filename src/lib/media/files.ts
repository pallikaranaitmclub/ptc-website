/**
 * Limits and checks for uploaded files, shared by the browser (before upload)
 * and the server (after upload, on the stored bytes, so a changed browser
 * cannot skip them). Messages are in plain words for ExCom admins.
 */

const MB = 1024 * 1024;

export const MEDIA_LIMITS = {
  /** A photo as chosen on the phone, before it is made smaller. */
  photoInputBytes: 15 * MB,
  /** Longest side of a stored photo, in pixels. */
  photoMaxEdge: 2000,
  /** Longest side of a newsletter cover. */
  coverMaxEdge: 1200,
  /** A person's photo as chosen, before it is made smaller (JPG, PNG or WebP only). */
  personPhotoInputBytes: 10 * MB,
  /** Longest side of a stored person photo (round portraits of at most 80px on the site). */
  personPhotoMaxEdge: 800,
  /** Re-encoding quality (0 to 1). */
  quality: 0.8,
  /** A stored, already resized photo or cover. */
  storedImageBytes: 5 * MB,
  pdfBytes: 10 * MB,
  /** How long a public file may be cached (seconds): a photo whose consent is withdrawn stops showing within this time. */
  publicCacheSeconds: 300,
  /** How long an admin preview link works (seconds). */
  previewSeconds: 300,
} as const;

export const FILE_MESSAGES = {
  notImage: "This is not a photo. Choose a JPEG, PNG or WebP picture.",
  emptyFile: "This file is empty. Choose another one.",
  photoTooBig: "This photo is larger than 15 MB. Choose a smaller photo.",
  cannotOpen: "This photo could not be opened. Try a JPEG or PNG photo.",
  cannotShrink: "This browser could not make the photo smaller. Try another browser, such as Chrome.",
  notPdf: "This is not a PDF file. Save the newsletter as a PDF and try again.",
  pdfTooBig: "The PDF is larger than 10 MB. Make it smaller (for example with a PDF compress tool) and try again.",
  uploadFailed: "The upload did not finish. Check your internet connection and try again.",
  personPhotoType: "This file cannot be used. Choose a JPG, PNG or WebP photo.",
  personPhotoTooBig: "This photo is larger than 10 MB. Choose a smaller photo.",
} as const;

export type SniffedType = "image/webp" | "image/jpeg" | "image/png" | "application/pdf";

/** What the first bytes of a file say it is (magic numbers), whatever its name or declared type. */
export function sniffType(bytes: Uint8Array): SniffedType | null {
  const at = (i: number, ...v: number[]) => v.every((b, j) => bytes[i + j] === b);
  if (bytes.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (bytes.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (bytes.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (looksLikePdf(bytes)) return "application/pdf";
  return null;
}

/** How many first bytes the server reads to check a stored file (type, Exif). */
export const CHECK_BYTES = 32;

/**
 * Does a picture still carry Exif details (which can hold the GPS place it was
 * taken)? Looks only at the first CHECK_BYTES bytes: a JPEG whose first
 * segments (within those bytes) include APP1 "Exif", or an extended WebP
 * (VP8X) whose flags byte (offset 20) has the EXIF bit (0x08). The browser
 * re-encodes photos on the admin page, which leaves no Exif.
 */
export function hasExif(bytes: Uint8Array): boolean {
  const b = bytes.subarray(0, CHECK_BYTES);
  const at = (i: number, ...v: number[]) => v.every((x, j) => b[i + j] === x);
  const ascii = (t: string) => [...t].map((c) => c.charCodeAt(0));
  if (b.length >= 21 && at(0, ...ascii("RIFF")) && at(8, ...ascii("WEBP")) && at(12, ...ascii("VP8X"))) return (b[20] & 0x08) !== 0;
  if (b.length >= 4 && at(0, 0xff, 0xd8)) {
    // walk the APPn segments that start within the bytes read
    let pos = 2;
    while (pos + 4 <= b.length && b[pos] === 0xff && b[pos + 1] >= 0xe0 && b[pos + 1] <= 0xef) {
      if (b[pos + 1] === 0xe1 && at(pos + 4, ...ascii("Exif"))) return true;
      pos += 2 + ((b[pos + 2] << 8) | b[pos + 3]);
    }
  }
  return false;
}

/** A PDF file starts with "%PDF-". */
export function looksLikePdf(bytes: Uint8Array): boolean {
  return bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
}

/** The checks before a photo is made smaller. null when it may go ahead. */
export function checkPhotoFile(file: { type: string; size: number }): string | null {
  if (!file.type.startsWith("image/")) return FILE_MESSAGES.notImage;
  if (file.size === 0) return FILE_MESSAGES.emptyFile;
  if (file.size > MEDIA_LIMITS.photoInputBytes) return FILE_MESSAGES.photoTooBig;
  return null;
}

/** The picture types a person photo may be chosen as. */
export const PERSON_PHOTO_INPUT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/**
 * The checks before a person's photo is made smaller: a JPG, PNG or WebP (by
 * its declared type and by its first bytes, so a renamed file is caught), not
 * empty, at most 10 MB. null when it may go ahead.
 */
export function checkPersonPhotoFile(file: { type: string; size: number }, firstBytes: Uint8Array): string | null {
  const allowed: readonly string[] = PERSON_PHOTO_INPUT_TYPES;
  if (!allowed.includes(file.type)) return FILE_MESSAGES.personPhotoType;
  if (file.size === 0) return FILE_MESSAGES.emptyFile;
  if (file.size > MEDIA_LIMITS.personPhotoInputBytes) return FILE_MESSAGES.personPhotoTooBig;
  const sniffed = sniffType(firstBytes);
  if (!sniffed || !allowed.includes(sniffed)) return FILE_MESSAGES.personPhotoType;
  return null;
}

/** The checks for a newsletter PDF on its size and first bytes. null when it may go ahead. */
export function checkPdfBytes(size: number, firstBytes: Uint8Array): string | null {
  if (size === 0) return FILE_MESSAGES.emptyFile;
  if (!looksLikePdf(firstBytes)) return FILE_MESSAGES.notPdf;
  if (size > MEDIA_LIMITS.pdfBytes) return FILE_MESSAGES.pdfTooBig;
  return null;
}

/** "1.2 MB", "340 KB": file sizes for people. */
export function formatBytes(bytes: number): string {
  if (bytes >= MB) return `${(bytes / MB).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
