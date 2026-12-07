"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { adminGate } from "@/lib/admin/guard";
import { parseNewsletterForm, parsePhotoForm, parsePhotoKind, parseUploadRequest, uploadedNames } from "@/lib/admin/media-forms";
import {
  MEDIA_MESSAGES,
  addUploadedPhotos,
  deleteNewsletterAndFiles,
  deletePhotoAndFile,
  isFieldProblem,
  saveNewsletterChoice,
  savePhotoChoice,
} from "@/lib/admin/media-flows";
import { ADMIN_MESSAGES, adminErrorMessage } from "@/lib/admin/messages";
import { refreshPublic } from "@/lib/admin/revalidate";
import { isUuid } from "@/lib/admin/validate";
import { FILE_MESSAGES } from "@/lib/media/files";
import { newUploadName } from "@/lib/media/paths";

/**
 * The gallery and newsletter screens. Every action checks the admin first
 * (adminGate), then the form, then works through the admin's own session (RLS
 * and the storage policies decide), in the order the database requires
 * (src/lib/admin/media-flows.ts), then refreshes the public pages.
 */

const NOT_FOUND = "That item was not found. Please reload the page.";

function idOf(fd: FormData): string | null {
  const v = fd.get("id");
  return typeof v === "string" && isUuid(v) ? v : null;
}

function refreshAdmin(): void {
  revalidatePath("/admin", "layout");
}

function problem(e: unknown): AdminActionState {
  if (isFieldProblem(e)) return failed(ADMIN_MESSAGES.checkForm, { [e.field]: e.message });
  return failed(adminErrorMessage(e));
}

/**
 * A signed upload URL in private-media for one file. Every upload starts
 * private and gets a new random name (the link can be used again until it
 * expires, so a name is never handed out twice).
 */
export async function prepareUpload(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const parsed = parseUploadRequest(fd);
  if (!parsed.ok) return failed(FILE_MESSAGES.uploadFailed, parsed.fieldErrors);
  const { kind, group, contentType } = parsed.value;
  const name = newUploadName(kind, group, contentType, crypto.randomUUID());
  if (!name) return failed(FILE_MESSAGES.uploadFailed);
  try {
    if (kind === "photo" && !(await gate.data.listMeetings()).some((m) => m.number === group)) return failed(NOT_FOUND);
    return done("", { upload: await gate.data.createUploadUrl(name) });
  } catch (e) {
    return problem(e);
  }
}

/** After the browser uploaded photos: save them as one kind (poster, group, winner, moment), private and without consent. */
export async function addPhotos(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const meetingId = fd.get("meeting_id");
  if (typeof meetingId !== "string" || !isUuid(meetingId)) return failed(NOT_FOUND);
  const names = uploadedNames(fd);
  if (names.length === 0) return failed("Choose at least one photo.");
  const kind = parsePhotoKind(fd);
  if (!kind) return failed("Choose what kind of photos these are.");
  let outcome;
  try {
    outcome = await addUploadedPhotos(gate.data, meetingId, names, kind);
  } catch (e) {
    return problem(e);
  }
  refreshAdmin();
  const added =
    outcome.added === 0
      ? ""
      : `${outcome.added === 1 ? "1 photo added" : `${outcome.added} photos added`}. Only admins can see ${outcome.added === 1 ? "it" : "them"} until you add a description, tick consent and publish.`;
  if (outcome.problems.length > 0) return failed([added, ...new Set(outcome.problems)].filter(Boolean).join(" "));
  return done(added);
}

/** Kind, caption, description, consent and Publish for one photo; moves the file as needed. */
export async function savePhoto(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const parsed = parsePhotoForm(fd);
  if (!parsed.ok) return failed(ADMIN_MESSAGES.checkForm, parsed.fieldErrors);
  const { id, choice } = parsed.value;
  let isPublic: boolean;
  try {
    ({ isPublic } = await savePhotoChoice(gate.data, id, choice));
  } catch (e) {
    refreshPublic(CONTENT_TAGS.photos);
    refreshAdmin();
    return problem(e);
  }
  refreshPublic(CONTENT_TAGS.photos);
  refreshAdmin();
  if (isPublic) return done("Saved. This photo is on the website.");
  if (choice.published && !choice.consent) return done(MEDIA_MESSAGES.savedNotPublic);
  return done("Saved. Only admins can see this photo.");
}

/** Deletes the file, then the photo. */
export async function deletePhoto(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id) return failed(NOT_FOUND);
  try {
    await deletePhotoAndFile(gate.data, id);
  } catch (e) {
    refreshPublic(CONTENT_TAGS.photos);
    return problem(e);
  }
  refreshPublic(CONTENT_TAGS.photos);
  refreshAdmin();
  return done("Deleted. The photo and its file are gone.");
}

/** Add or edit an issue; the PDF and cover move to public-media only when it is published. */
export async function saveNewsletter(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const raw = fd.get("id");
  const id = typeof raw === "string" && raw !== "" ? (isUuid(raw) ? raw : false) : null;
  if (id === false) return failed(NOT_FOUND);
  const parsed = parseNewsletterForm(fd);
  if (!parsed.ok) return failed(ADMIN_MESSAGES.checkForm, parsed.fieldErrors);
  let savedId: string;
  try {
    savedId = await saveNewsletterChoice(gate.data, id, parsed.value);
  } catch (e) {
    refreshPublic(CONTENT_TAGS.newsletters);
    return problem(e);
  }
  refreshPublic(CONTENT_TAGS.newsletters);
  refreshAdmin();
  redirect(`/admin/newsletters/${savedId}?saved=1`);
}

export async function deleteNewsletter(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const gate = await adminGate();
  if (!gate.ok) return failed(gate.message);
  const id = idOf(fd);
  if (!id) return failed(NOT_FOUND);
  try {
    await deleteNewsletterAndFiles(gate.data, id);
  } catch (e) {
    refreshPublic(CONTENT_TAGS.newsletters);
    return problem(e);
  }
  refreshPublic(CONTENT_TAGS.newsletters);
  refreshAdmin();
  redirect("/admin/newsletters?deleted=1");
}
