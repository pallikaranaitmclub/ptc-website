import { PHOTO_KINDS, type PhotoKind } from "@/lib/forms/backend/types";
import { UPLOAD_TYPES, hasGroup, type UploadKind } from "@/lib/media/paths";
import type { NewsletterChoice, PersonPhotoChoice, PhotoChoice } from "./media-flows";
import type { Person } from "./types";
import { isUuid, type Parsed } from "./validate";

/** Form checks for the gallery and newsletter screens. Messages in plain words. */

type FieldErrors = Record<string, string>;

function str(fd: FormData, name: string): string {
  const v = fd.get(name);
  return typeof v === "string" ? v.trim() : "";
}

const chars = (s: string) => [...s].length;
const on = (fd: FormData, name: string) => fd.get(name) === "on" || fd.get(name) === "true";

/** The same consent wording for every kind of photo (poster, group photo, winners, moments). */
export const CONSENT_TEXT = "Everyone shown agreed to be on the website, and no children are shown";

/** The kinds as the admin screens name them, in the order the public pages show them. */
export const PHOTO_KIND_LABELS: Record<PhotoKind, { button: string; option: string; group: string }> = {
  poster: { button: "Poster", option: "Poster", group: "Poster" },
  group: { button: "Group photo", option: "Group photo", group: "Group photos" },
  winner: { button: "Winners", option: "Winner photo", group: "Winners" },
  moment: { button: "Moments", option: "Moment", group: "Moments" },
};

/** On screen next to the poster upload and the photo lists: the one-poster rule in plain words. */
export const ONE_POSTER_RULE =
  "A meeting shows one poster. To show a different poster, unpublish the current one first, then publish the new one. Extra posters stay private.";

const isPhotoKind = (v: string): v is PhotoKind => (PHOTO_KINDS as readonly string[]).includes(v);

/** The kind of a new upload ("photo_kind"): moment when not given, null when it is not a kind. */
export function parsePhotoKind(fd: FormData): PhotoKind | null {
  const v = str(fd, "photo_kind");
  if (v === "") return "moment";
  return isPhotoKind(v) ? v : null;
}

/** A person photo has no group (its name is people/<random>): any group sent is ignored and 0 is used. */
export function parseUploadRequest(fd: FormData): Parsed<{ kind: UploadKind; group: number; contentType: string }> {
  const kind = str(fd, "kind") as UploadKind;
  const contentType = str(fd, "content_type");
  const known = Object.hasOwn(UPLOAD_TYPES, kind);
  const group = known && !hasGroup(kind) ? 0 : Number(str(fd, "group"));
  const badGroup = known && hasGroup(kind) && (!Number.isInteger(group) || group < 1 || group > 999_999);
  if (!known || badGroup || !UPLOAD_TYPES[kind].includes(contentType)) {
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
  const kindRaw = str(fd, "photo_kind");
  if (kindRaw !== "" && !isPhotoKind(kindRaw)) errors.photo_kind = "Choose what kind of photo this is.";
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  const kind = kindRaw === "" ? undefined : (kindRaw as PhotoKind);
  return {
    ok: true,
    value: { id, choice: { caption: caption || null, altText: alt || null, consent: on(fd, "consent"), published: on(fd, "published"), kind } },
  };
}

/** The photo part of the person form: the name of a just-uploaded file (hidden field) and the Remove switch. */
export function parsePersonPhoto(fd: FormData): PersonPhotoChoice {
  const name = str(fd, "photo_name");
  return { newName: name === "" ? null : name, remove: on(fd, "remove_photo") };
}

/** Under a person's photo and after Save: who can see a photo that is not on the website, and which switch shows it. */
export const PERSON_PHOTO_NOTES = {
  photoOff: "Only admins can see this photo until you tick Show their photo.",
  profileOff: "Only admins can see this photo until you tick Show this person on the website.",
  bothOff: "Only admins can see this photo until you tick Show this person on the website and Show their photo.",
} as const;

/** null when there is no photo, or both switches are on (Save puts it on the website). */
export function personPhotoNote(p: Pick<Person, "photoPath" | "consentProfile" | "consentPhoto">): string | null {
  if (!p.photoPath || (p.consentProfile && p.consentPhoto)) return null;
  if (!p.consentPhoto && !p.consentProfile) return PERSON_PHOTO_NOTES.bothOff;
  if (!p.consentPhoto) return PERSON_PHOTO_NOTES.photoOff;
  return PERSON_PHOTO_NOTES.profileOff;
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
