import { UPLOAD_TYPES, type UploadKind } from "@/lib/media/paths";
import type { NewsletterChoice, PhotoChoice } from "./media-flows";
import { isUuid, type Parsed } from "./validate";

/** Form checks for the gallery and newsletter screens. Messages in plain words. */

type FieldErrors = Record<string, string>;

function str(fd: FormData, name: string): string {
  const v = fd.get(name);
  return typeof v === "string" ? v.trim() : "";
}

const chars = (s: string) => [...s].length;
const on = (fd: FormData, name: string) => fd.get(name) === "on" || fd.get(name) === "true";

export const CONSENT_TEXT = "Everyone clearly shown in this photo agreed to be on the website, and no children are shown";

export function parseUploadRequest(fd: FormData): Parsed<{ kind: UploadKind; group: number; contentType: string }> {
  const kind = str(fd, "kind") as UploadKind;
  const group = Number(str(fd, "group"));
  const contentType = str(fd, "content_type");
  if (!(kind in UPLOAD_TYPES) || !Number.isInteger(group) || group < 1 || group > 999_999 || !UPLOAD_TYPES[kind].includes(contentType)) {
    return { ok: false, fieldErrors: { file: "This file cannot be uploaded here." } };
  }
  return { ok: true, value: { kind, group, contentType } };
}

export function parsePhotoForm(fd: FormData): Parsed<{ id: string; choice: PhotoChoice }> {
  const errors: FieldErrors = {};
  const id = str(fd, "id");
  if (!isUuid(id)) errors.id = "That photo was not found. Please reload the page.";
  const caption = str(fd, "caption");
  if (chars(caption) > 300) errors.caption = "Keep the caption to 300 characters or fewer.";
  const alt = str(fd, "alt_text");
  if (chars(alt) > 300) errors.alt_text = "Keep the description to 300 characters or fewer.";
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return {
    ok: true,
    value: { id, choice: { caption: caption || null, altText: alt || null, consent: on(fd, "consent"), published: on(fd, "published") } },
  };
}

/** The uploaded file names sent with "Add these photos". */
export function uploadedNames(fd: FormData): string[] {
  return fd
    .getAll("name")
    .filter((v): v is string => typeof v === "string")
    .slice(0, 50);
}

export function parseNewsletterForm(fd: FormData): Parsed<NewsletterChoice> {
  const errors: FieldErrors = {};
  const numberRaw = str(fd, "issue_number");
  const issueNumber = /^\d{1,6}$/.test(numberRaw) ? Number(numberRaw) : NaN;
  if (!(issueNumber >= 1)) errors.issue_number = "Write the issue number, for example 12.";
  const title = str(fd, "title");
  if (title === "") errors.title = "Write the title of this issue.";
  else if (chars(title) > 200) errors.title = "Keep the title to 200 characters or fewer.";
  const month = str(fd, "month");
  let publishedOn: string | null = null;
  if (month !== "") {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
    if (!m || Number(m[1]) < 2000 || Number(m[1]) > 2100) errors.month = "Choose the month and year of this issue.";
    else publishedOn = `${month}-01`;
  } else {
    errors.month = "Choose the month and year of this issue.";
  }
  const name = (field: string) => {
    const v = str(fd, field);
    return v === "" ? null : v;
  };
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return {
    ok: true,
    value: {
      issueNumber,
      title,
      publishedOn,
      published: on(fd, "published"),
      newPdf: name("pdf_name"),
      newCover: name("cover_name"),
      removeCover: on(fd, "remove_cover"),
    },
  };
}
