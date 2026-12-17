import { CHECK_BYTES, FILE_MESSAGES, MEDIA_LIMITS, checkPdfBytes, hasExif, sniffType } from "@/lib/media/files";
import { UPLOAD_TYPES, inBucket, isPublicPath, isUploadName, joinPath, splitPath, type UploadKind } from "@/lib/media/paths";
import { ONE_POSTER } from "./messages";
import { AdminError, isAdminError, type AdminData, type AdminNewsletter, type MediaBucket, type PersonInput, type PhotoKind } from "./types";

/**
 * The gallery and newsletter changes, in the order the database requires
 * (docs/database.md, "Storage"; supabase/migrations/20261202090400_storage.sql
 * and 20261202090700_newsletter_files.sql). Shared by both data layers, so
 * the unit tests on the fake check the same order the real database sees.
 *
 * - Every upload lands in private-media first (signed upload URL, a new
 *   random name each time) and is checked on the stored file: its content
 *   type, its first bytes and, for pictures, no Exif (GPS) details.
 * - Make public: save the row with consent (photos) or published (issues) and
 *   the public-media path, then move the file there; a photo is marked
 *   published only after its file is public. If the move is refused, the row
 *   is put back. A later save repairs a publish that stopped half way: a
 *   public row whose file is still in private-media gets its file moved.
 * - Make private: move the file back to private-media first, then change the
 *   row. A photo is first switched to "not published" (allowed while the file
 *   is public), so the page never lists a file that is being moved. If the
 *   private name is taken (an upload link can be used again until it
 *   expires), the public file is deleted instead and the private copy kept:
 *   withdrawal always wins.
 * - Delete: remove the file, then the row.
 * - People: the same order for a person's photo (people.photo_path, public
 *   only with consent_profile and consent_photo): savePersonChoice below.
 */

/** A form problem to show next to a field. */
export class FieldProblem extends Error {
  constructor(
    public readonly field: string,
    message: string,
  ) {
    super(message);
    this.name = "FieldProblem";
  }
}

export const isFieldProblem = (e: unknown): e is FieldProblem => e instanceof Error && e.name === "FieldProblem";

export const MEDIA_MESSAGES = {
  altNeeded: "Describe the photo for people who cannot see it before you publish it.",
  savedNotPublic: "Saved. It is not on the website, because the consent box is not ticked.",
  pdfNeeded: "Add the newsletter PDF.",
  issueTaken: "Another issue already has this number. Use a different number.",
  notUploaded: "That file did not arrive. Please upload it again.",
  storedImageTooBig: "That picture is still too large after shrinking. Choose a smaller photo.",
  notPicture: "That file is not a JPEG or WebP picture. Please choose the photo again.",
  wrongType: "That file was not saved as a JPEG, WebP or PDF file. Please upload it again from this page.",
  hiddenDetails:
    "That picture still has hidden details in it, such as the place it was taken. Please upload it again from the admin page, which removes them.",
  onePoster: ONE_POSTER,
} as const;

/** Re-throws PT409 with what it was about, so the message can say "this photo" or "this issue". */
async function about<T>(what: "photo" | "newsletter", run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (isAdminError(e) && e.code === "public_file" && e.detail !== what) throw new AdminError("public_file", what);
    throw e;
  }
}

/** Is a freshly uploaded private file what it claims to be? Removes it and says why when it is not. */
async function checkUpload(data: AdminData, kind: UploadKind, name: string): Promise<string | null> {
  const info = await data.fileInfo("private-media", name);
  if (!info) return MEDIA_MESSAGES.notUploaded;
  let problem: string | null = null;
  // The type storage will serve it with (a public file keeps it), not only what its bytes say.
  if (!info.contentType || !UPLOAD_TYPES[kind].includes(info.contentType)) problem = MEDIA_MESSAGES.wrongType;
  if (!problem) {
    const start = (await data.readFileStart("private-media", name, CHECK_BYTES)) ?? new Uint8Array();
    if (kind === "newsletter_pdf") {
      problem = checkPdfBytes(info.size, start);
    } else {
      const type = sniffType(start);
      problem =
        type !== "image/webp" && type !== "image/jpeg"
          ? MEDIA_MESSAGES.notPicture
          : hasExif(start)
            ? MEDIA_MESSAGES.hiddenDetails
            : info.size > MEDIA_LIMITS.storedImageBytes
              ? MEDIA_MESSAGES.storedImageTooBig
              : null;
    }
  }
  if (problem) await data.removeFile("private-media", name);
  return problem;
}

// Photos -------------------------------------------------------------------------

export type PhotoUploadOutcome = { added: number; problems: string[] };

/** After the browser has uploaded photos to private-media: check each file, then save its row (private, no consent) as this kind. */
export async function addUploadedPhotos(data: AdminData, meetingId: string, names: string[], kind: PhotoKind = "moment"): Promise<PhotoUploadOutcome> {
  const meeting = await data.getMeeting(meetingId);
  if (!meeting) throw new AdminError("not_found", "reference");
  const out: PhotoUploadOutcome = { added: 0, problems: [] };
  for (const name of names) {
    if (!isUploadName("photo", meeting.number, name)) {
      out.problems.push(MEDIA_MESSAGES.notUploaded);
      continue;
    }
    const problem = await checkUpload(data, "photo", name);
    if (problem) {
      out.problems.push(problem);
      continue;
    }
    try {
      await data.insertPhoto({ meetingId, storagePath: joinPath("private-media", name), caption: null, altText: null, kind });
      out.added += 1;
    } catch (e) {
      await data.removeFile("private-media", name);
      throw e;
    }
  }
  return out;
}

/** kind left out keeps the photo's kind. */
export type PhotoChoice = { caption: string | null; altText: string | null; consent: boolean; published: boolean; kind?: PhotoKind };

/** A second published poster for one meeting: the same plain message for the fake and the database. */
async function onePoster<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (isAdminError(e) && e.code === "duplicate" && e.detail === "poster") throw new FieldProblem("published", MEDIA_MESSAGES.onePoster);
    throw e;
  }
}

/**
 * Saves a photo's words, kind and switches, moving the file between the
 * buckets in the required order. Without the consent tick a photo is never
 * published: "Publish" on without consent saves it as not published (the
 * screen says so). A meeting shows one poster: publishing a second one is
 * refused before anything moves (the database index refuses it too), so the
 * admin unpublishes the first poster, then publishes the new one.
 */
export async function savePhotoChoice(data: AdminData, id: string, choice: PhotoChoice): Promise<{ isPublic: boolean }> {
  const want = { ...choice, published: choice.published && choice.consent };
  if (want.published && !want.altText) throw new FieldProblem("alt_text", MEDIA_MESSAGES.altNeeded);
  const photo = await data.getPhoto(id);
  if (!photo) throw new AdminError("not_found");
  const file = splitPath(photo.storagePath);
  if (!file) throw new AdminError("invalid", "storage_path");
  const wantPublic = want.consent && want.published;
  const isPublic = file.bucket === "public-media";
  const kind = want.kind ?? photo.kind;
  const words = { caption: want.caption, altText: want.altText, ...(kind !== photo.kind && { kind }) };
  if (wantPublic && kind === "poster" && photo.meetingId) {
    const others = await data.listPhotos(photo.meetingId);
    if (others.some((o) => o.id !== id && o.kind === "poster" && o.published)) throw new FieldProblem("published", MEDIA_MESSAGES.onePoster);
  }

  return onePoster(() => about("photo", async () => {
    if (!isPublic && wantPublic) {
      // 1. the row first: consent on and the public path (not yet published, so no page lists it)
      await data.updatePhoto(id, { ...words, consentConfirmed: true, published: false, storagePath: inBucket(photo.storagePath, "public-media") });
      // 2. then the file (already there after a lost answer: fine)
      try {
        await moveIfThere(data, file.name, "private-media", "public-media");
      } catch (e) {
        await data.updatePhoto(id, { storagePath: photo.storagePath, consentConfirmed: photo.consentConfirmed, published: photo.published });
        throw e;
      }
      // 3. now it may show
      await data.updatePhoto(id, { published: true });
      return { isPublic: true };
    }
    if (isPublic && !wantPublic) {
      // 0. off the page at once (keeps path and consent, always allowed)
      if (photo.published) await data.updatePhoto(id, { published: false });
      // 1. the file out of public-media first
      await withdrawFile(data, file.name);
      // 2. then consent and the path
      await data.updatePhoto(id, { ...words, consentConfirmed: want.consent, published: want.published, storagePath: inBucket(photo.storagePath, "private-media") });
      return { isPublic: false };
    }
    // A public row whose file is still in private-media (a publish that stopped
    // half way): move the file first, so the page never lists a missing file.
    if (isPublic && want.published) await moveIfThere(data, file.name, "private-media", "public-media");
    await data.updatePhoto(id, { ...words, consentConfirmed: want.consent, published: want.published });
    return { isPublic };
  }));
}

/** Moves a file unless it is already where it should be (or in neither bucket). */
async function moveIfThere(data: AdminData, name: string, from: MediaBucket, to: MediaBucket): Promise<void> {
  try {
    await data.moveFile(name, from, to);
  } catch (e) {
    if (isAdminError(e) && e.code === "not_found" && (await data.fileInfo(to, name))) return;
    if (isAdminError(e) && e.code === "not_found" && !(await data.fileInfo(from, name))) return;
    throw e;
  }
}

/**
 * Takes a file out of public-media: moves it back to private-media, or, when
 * that name is taken in private-media (an upload link can be used again until
 * it expires), deletes the public file and keeps the private copy. Withdrawal
 * always wins.
 */
async function withdrawFile(data: AdminData, name: string): Promise<void> {
  try {
    await moveIfThere(data, name, "public-media", "private-media");
  } catch (e) {
    if (!(isAdminError(e) && e.code === "duplicate")) throw e;
    await data.removeFile("public-media", name);
  }
}

/** Deletes the file first, then the row. */
export async function deletePhotoAndFile(data: AdminData, id: string): Promise<void> {
  const photo = await data.getPhoto(id);
  if (!photo) throw new AdminError("not_found");
  const file = splitPath(photo.storagePath);
  if (file) await data.removeFile(file.bucket, file.name);
  await about("photo", () => data.deletePhoto(id));
}

// People ---------------------------------------------------------------------------

/** The photo part of a person's Save: a file just uploaded to private-media (Add or Replace), or Remove. */
export type PersonPhotoChoice = { newName: string | null; remove: boolean };

/** Where the person's photo is after the save. */
export type PersonPhotoState = "none" | "private" | "public";

/** Is this file already some person's photo (in either bucket)? Such a name is never taken over, checked or removed. */
async function personFileInUse(data: AdminData, name: string): Promise<boolean> {
  return (await data.listPeople()).some((p) => splitPath(p.photoPath)?.name === name);
}

/**
 * A person photo the browser uploaded for a Save that stopped before the
 * photo flow ran (a form problem, a bad id): removes it from private-media,
 * unless the name is not a server-made people/ name or a person already uses
 * that file.
 */
export async function discardPersonUpload(data: AdminData, name: string | null): Promise<void> {
  if (!name || !isUploadName("person_photo", 0, name)) return;
  if (await personFileInUse(data, name)) return;
  await data.removeFile("private-media", name);
}

/**
 * Saves a person (add or edit) with their photo, in the order the database
 * requires. The photo is public only with both "Show this person on the
 * website" and "Show their photo"; otherwise it stays in, or goes back to,
 * private-media.
 *
 * 1. A new upload is checked (a server-made people/ name that no person uses
 *    yet, the stored file is a picture without Exif).
 * 2. An old public file that must stop being public (consent off, Replace or
 *    Remove) is moved back to private-media first.
 * 3. The row is saved with the consents and the new path.
 * 4. A public photo's file is moved to public-media. If refused on Replace,
 *    the row goes back to the old photo (and an old public file back to
 *    public-media) and the new upload is dropped; otherwise the row is put
 *    back to the private path. The error is shown either way.
 * 5. A replaced or removed old file is deleted, from either bucket, once the
 *    new photo is in place.
 *
 * Only a people/ file belongs to the person. An old path to any other file
 * (a gallery photo) is only unlinked from the row on Replace or Remove: that
 * file is never moved or deleted here (the database refuses to unlink a
 * public one, so nothing changes then).
 *
 * If the row cannot be saved, a new upload is not kept, an old public file
 * that Replace or Remove took out goes back to public-media, and a file
 * withdrawn because consent went off stays private.
 */
export async function savePersonChoice(data: AdminData, id: string | null, input: PersonInput, photo: PersonPhotoChoice): Promise<{ id: string; photo: PersonPhotoState }> {
  const { newName } = photo;
  if (newName) {
    if (!isUploadName("person_photo", 0, newName)) throw new FieldProblem("photo", MEDIA_MESSAGES.notUploaded);
    if (await personFileInUse(data, newName)) throw new FieldProblem("photo", MEDIA_MESSAGES.notUploaded);
    const p = await checkUpload(data, "person_photo", newName);
    if (p) throw new FieldProblem("photo", p);
  }
  let rowSaved = false;
  try {
    const existing = id === null ? null : await data.getPerson(id);
    if (id !== null && !existing) throw new AdminError("not_found");
    const old = splitPath(existing?.photoPath);
    const ownOld = !!old && old.name.startsWith("people/");
    const wantPublic = input.consentProfile && input.consentPhoto;
    const keepOld = !!old && !newName && !photo.remove;
    const bucket: MediaBucket = wantPublic ? "public-media" : "private-media";
    // the file this save may move to public-media: a new upload, or the person's own kept file
    const name = newName ?? (keepOld && ownOld ? old.name : null);
    const path = name ? joinPath(bucket, name) : keepOld ? existing!.photoPath : null;
    const oldGoes = !!old && !keepOld;

    // 2. the old public file out of public-media first
    const withdraw = ownOld && old.bucket === "public-media" && (oldGoes || !wantPublic);
    if (withdraw) await withdrawFile(data, old.name);

    // 3. the row
    let savedId: string;
    try {
      savedId = await data.savePerson(id, { ...input, photoPath: path });
      rowSaved = true;
    } catch (e) {
      // Replace or Remove did not happen: the old file goes back where the row
      // says it is. Consent going off is never undone: that file stays private.
      if (withdraw && wantPublic) await moveIfThere(data, old.name, "private-media", "public-media").catch(() => {});
      throw e;
    }

    // 4. the file, now that a consented row points at it
    let refused: unknown = null;
    if (name && wantPublic) {
      try {
        await moveIfThere(data, name, "private-media", "public-media");
      } catch (e) {
        refused = e;
        const putBack = async (): Promise<boolean> => {
          if (!(newName && oldGoes)) return false;
          try {
            await data.savePerson(savedId, { ...input, photoPath: existing!.photoPath });
          } catch {
            return false;
          }
          if (withdraw) await moveIfThere(data, old.name, "private-media", "public-media").catch(() => {});
          await data.removeFile("private-media", newName).catch(() => {});
          return true;
        };
        if (!(await putBack())) await data.savePerson(savedId, { ...input, photoPath: joinPath("private-media", name) }).catch(() => {});
      }
    }
    if (refused) throw refused;

    // 5. the old file, now that no row points at it
    if (oldGoes && ownOld) {
      await data.removeFile("private-media", old.name);
      await data.removeFile("public-media", old.name);
    }
    return { id: savedId, photo: !path ? "none" : isPublicPath(path) ? "public" : "private" };
  } catch (e) {
    // a file uploaded for a change that did not happen is not kept
    if (newName && !rowSaved) await data.removeFile("private-media", newName).catch(() => {});
    throw e;
  }
}

// Newsletters ----------------------------------------------------------------------

export type NewsletterChoice = {
  issueNumber: number;
  title: string;
  /** YYYY-MM-01 */
  publishedOn: string | null;
  published: boolean;
  /** Names of files just uploaded to private-media, if any. */
  newPdf: string | null;
  newCover: string | null;
  removeCover: boolean;
};

const filesOf = (n: Pick<AdminNewsletter, "pdfPath" | "coverPath">) => [n.pdfPath, n.coverPath].filter((p): p is string => p !== null);

async function checkNewFiles(data: AdminData, want: NewsletterChoice): Promise<void> {
  if (want.newPdf) {
    if (!isUploadName("newsletter_pdf", want.issueNumber, want.newPdf)) throw new FieldProblem("pdf", MEDIA_MESSAGES.notUploaded);
    const p = await checkUpload(data, "newsletter_pdf", want.newPdf);
    if (p) throw new FieldProblem("pdf", p);
  }
  if (want.newCover) {
    if (!isUploadName("newsletter_cover", want.issueNumber, want.newCover)) throw new FieldProblem("cover", MEDIA_MESSAGES.notUploaded);
    const p = await checkUpload(data, "newsletter_cover", want.newCover);
    if (p) throw new FieldProblem("cover", p);
  }
}

/** Issue number taken: the same plain message for the fake and the database. */
async function numbered<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (isAdminError(e) && e.code === "duplicate") throw new FieldProblem("issue_number", MEDIA_MESSAGES.issueTaken);
    throw e;
  }
}

/**
 * Publishes: the row first (published, public paths; the database refuses a
 * public file for a draft issue), then the files. Puts everything back if a
 * move is refused.
 */
async function publishIssue(data: AdminData, id: string, n: AdminNewsletter): Promise<void> {
  const paths = filesOf(n);
  await data.updateNewsletter(id, {
    published: true,
    pdfPath: n.pdfPath && inBucket(n.pdfPath, "public-media"),
    coverPath: n.coverPath && inBucket(n.coverPath, "public-media"),
  });
  const moved: string[] = [];
  try {
    for (const p of paths) {
      const name = splitPath(p)!.name;
      await moveIfThere(data, name, "private-media", "public-media");
      moved.push(name);
    }
  } catch (e) {
    for (const name of moved) await withdrawFile(data, name);
    await data.updateNewsletter(id, { published: n.published, pdfPath: n.pdfPath, coverPath: n.coverPath });
    throw e;
  }
}

/** Unpublishes: the files back to private-media first, then the row. */
async function unpublishIssue(data: AdminData, id: string, n: AdminNewsletter): Promise<AdminNewsletter> {
  for (const p of filesOf(n).filter((x) => isPublicPath(x))) await withdrawFile(data, splitPath(p)!.name);
  const priv = (p: string | null) => p && inBucket(p, "private-media");
  const next = { ...n, published: false, pdfPath: priv(n.pdfPath), coverPath: priv(n.coverPath) };
  await data.updateNewsletter(id, { published: false, pdfPath: next.pdfPath, coverPath: next.coverPath });
  return next;
}

/** Adds (id null) or changes an issue, its files and its published switch. Returns the id. */
export async function saveNewsletterChoice(data: AdminData, id: string | null, want: NewsletterChoice): Promise<string> {
  await checkNewFiles(data, want);
  const cleanup = [want.newPdf, want.newCover].filter((x): x is string => !!x);
  try {
    return await about("newsletter", () => (id === null ? addIssue(data, want) : changeIssue(data, id, want)));
  } catch (e) {
    // Files uploaded for a change that did not happen are not kept.
    for (const name of cleanup) {
      const still = await data.listNewsletters().then((all) => all.some((n) => filesOf(n).some((p) => splitPath(p)!.name === name)));
      if (!still) await data.removeFile("private-media", name);
    }
    throw e;
  }
}

async function addIssue(data: AdminData, want: NewsletterChoice): Promise<string> {
  if (!want.newPdf) throw new FieldProblem("pdf", MEDIA_MESSAGES.pdfNeeded);
  const row: Omit<AdminNewsletter, "id"> = {
    issueNumber: want.issueNumber,
    title: want.title,
    publishedOn: want.publishedOn,
    pdfPath: joinPath("private-media", want.newPdf),
    coverPath: want.newCover ? joinPath("private-media", want.newCover) : null,
    published: false,
  };
  const id = await numbered(() => data.insertNewsletter(row));
  if (want.published) await publishIssue(data, id, { id, ...row });
  return id;
}

async function changeIssue(data: AdminData, id: string, want: NewsletterChoice): Promise<string> {
  let n = await data.getNewsletter(id);
  if (!n) throw new AdminError("not_found");
  const changesFiles = !!want.newPdf || !!want.newCover || (want.removeCover && n.coverPath !== null);
  const hasPublic = filesOf(n).some((p) => isPublicPath(p));
  if (hasPublic && (!want.published || changesFiles)) n = await unpublishIssue(data, id, n);

  const replaced: string[] = [];
  const pdfPath = want.newPdf ? joinPath("private-media", want.newPdf) : n.pdfPath;
  const coverPath = want.newCover ? joinPath("private-media", want.newCover) : want.removeCover ? null : n.coverPath;
  if (pdfPath !== n.pdfPath && n.pdfPath) replaced.push(n.pdfPath);
  if (coverPath !== n.coverPath && n.coverPath) replaced.push(n.coverPath);
  if (want.published && !pdfPath) throw new FieldProblem("pdf", MEDIA_MESSAGES.pdfNeeded);

  const stillPublic = n.published && filesOf(n).some((p) => isPublicPath(p));
  // A published issue whose file is still in private-media (a publish that stopped half way): move it now.
  if (stillPublic) for (const p of filesOf(n).filter((x) => isPublicPath(x))) await moveIfThere(data, splitPath(p)!.name, "private-media", "public-media");
  await numbered(() =>
    data.updateNewsletter(id, { issueNumber: want.issueNumber, title: want.title, publishedOn: want.publishedOn, pdfPath, coverPath, published: stillPublic }),
  );
  for (const p of replaced) {
    const f = splitPath(p);
    if (f) await data.removeFile(f.bucket, f.name);
  }
  const now = { ...n, issueNumber: want.issueNumber, title: want.title, publishedOn: want.publishedOn, pdfPath, coverPath, published: stillPublic };
  if (want.published && !stillPublic) await publishIssue(data, id, now);
  return id;
}

/** Deletes the files first, then the issue. */
export async function deleteNewsletterAndFiles(data: AdminData, id: string): Promise<void> {
  const n = await data.getNewsletter(id);
  if (!n) throw new AdminError("not_found");
  for (const p of filesOf(n)) {
    const f = splitPath(p);
    if (f) await data.removeFile(f.bucket, f.name);
  }
  await about("newsletter", () => data.deleteNewsletter(id));
}

/** The upload kinds and the plain message for a file that is not allowed (used by the prepare action). */
export const UPLOAD_REFUSED = FILE_MESSAGES.uploadFailed;
