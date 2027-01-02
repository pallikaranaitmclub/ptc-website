"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { signOut } from "@/lib/admin/auth";
import { ADMIN_MESSAGES } from "@/lib/admin/messages";
import { verifySecondStepCode } from "@/lib/admin/second-step";
import { refreshPublic } from "@/lib/admin/revalidate";
import { isEmail, isUuid, parseNewPassword } from "@/lib/admin/validate";
import { CONTENT_TAGS } from "@/lib/content/cache";
import type { MemberLoginState } from "@/lib/members/login-state";
import { getMemberContextForAction, requestMemberCode, setMemberPassword, signInMember, verifyMemberCode } from "@/lib/members/auth";
import { MEMBER_MESSAGES, memberErrorMessage } from "@/lib/members/messages";
import { isMemberError, MEMBER_BIO_MAX, type MemberData } from "@/lib/members/types";
import { parseSpecialDays } from "@/lib/special-days/dates";
import { cleanQuestion } from "@/lib/table-topics/saved";
import { slotKind, validateRoleDetails } from "@/lib/roles/site-booking";

/** Member sign-in with email and password, setting that password after an emailed code, My profile save and sign out. There is no sign-up. */

const text = (fd: FormData, name: string) => {
  const v = fd.get(name);
  return typeof v === "string" ? v : "";
};

const state = (step: MemberLoginState["step"], status: MemberLoginState["status"], message: string, email: string, fieldErrors: Record<string, string> = {}): MemberLoginState => ({
  step,
  status,
  message,
  fieldErrors,
  email,
});

/** The login page: email, password and the Turnstile token. */
export async function signInMemberAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const email = text(fd, "email").trim();
  const password = text(fd, "password");
  const fieldErrors: Record<string, string> = {};
  if (!isEmail(email)) fieldErrors.email = MEMBER_MESSAGES.enterEmail;
  if (!password) fieldErrors.password = MEMBER_MESSAGES.enterPassword;
  if (Object.keys(fieldErrors).length > 0) return failed(MEMBER_MESSAGES.checkForm, fieldErrors);
  const result = await signInMember(email, password, text(fd, "cf-turnstile-response").trim());
  if (result === "invalid") return failed(MEMBER_MESSAGES.wrongPassword);
  if (result === "captcha") return failed(MEMBER_MESSAGES.captcha);
  if (result === "too_many") return failed(MEMBER_MESSAGES.tooMany);
  if (result !== "ok") return failed(MEMBER_MESSAGES.unavailable);
  redirect("/members");
}

/** /members/password after the code: saves the new password; the member stays signed in. */
export async function setPasswordAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const parsed = parseNewPassword(fd);
  if (!parsed.ok) return failed(MEMBER_MESSAGES.checkForm, parsed.fieldErrors);
  const result = await setMemberPassword(parsed.value);
  if (result === "expired") redirect("/members/password?expired=1");
  // A login with an authenticator app enters its code first; nothing was saved.
  if (result === "needs_code") return failed(ADMIN_MESSAGES.appCodeFirst);
  if (result === "same") return failed(MEMBER_MESSAGES.checkForm, { password: MEMBER_MESSAGES.samePassword });
  if (result === "weak") return failed(MEMBER_MESSAGES.checkForm, { password: MEMBER_MESSAGES.weakPassword });
  if (result !== "ok") return failed(MEMBER_MESSAGES.unavailable);
  redirect("/members?password_saved=1");
}

/** /members/password for a login with an authenticator app: its 6 digit code, before the new password form. */
export async function verifyAppCodeAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const code = text(fd, "code").replace(/\s+/g, "");
  // both show under the code field
  if (!/^\d{6}$/.test(code)) return failed("", { code: ADMIN_MESSAGES.enterCode });
  const result = await verifySecondStepCode(code, { markSession: false });
  if (result === "wrong") return failed("", { code: ADMIN_MESSAGES.wrongCode });
  if (result === "too_many") return failed(`${MEMBER_MESSAGES.tooMany} ${MEMBER_MESSAGES.newCodeMayBeNeeded}`);
  if (result === "signed_out") return failed(MEMBER_MESSAGES.signedOut);
  if (result !== "ok") return failed(MEMBER_MESSAGES.unavailable);
  redirect("/members/password");
}

/** Set or reset a password, step 1: the email and the Turnstile token (src/components/forms/Turnstile.tsx puts it in cf-turnstile-response). */
export async function requestCodeAction(_prev: MemberLoginState, fd: FormData): Promise<MemberLoginState> {
  const email = text(fd, "email").trim();
  if (!isEmail(email)) return state("email", "error", MEMBER_MESSAGES.checkForm, email, { email: MEMBER_MESSAGES.enterEmail });
  const result = await requestMemberCode(email, text(fd, "cf-turnstile-response").trim());
  switch (result) {
    case "sent":
      return state("code", "ok", MEMBER_MESSAGES.codeSent, email);
    case "unknown_email":
      return state("email", "error", MEMBER_MESSAGES.unknownEmail, email);
    case "captcha":
      return state("email", "error", MEMBER_MESSAGES.captcha, email);
    case "too_many":
      return state("email", "error", MEMBER_MESSAGES.tooMany, email);
    default:
      return state("email", "error", MEMBER_MESSAGES.unavailable, email);
  }
}

/** Step 2: the 6 digit code (spaces are ignored). A right code signs in and opens the new password form. */
export async function verifyCodeAction(_prev: MemberLoginState, fd: FormData): Promise<MemberLoginState> {
  const email = text(fd, "email").trim();
  if (!isEmail(email)) return state("email", "error", MEMBER_MESSAGES.startAgain, "");
  const code = text(fd, "code").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) return state("code", "error", MEMBER_MESSAGES.checkForm, email, { code: MEMBER_MESSAGES.enterCode });
  const result = await verifyMemberCode(email, code);
  if (result === "invalid") return state("code", "error", MEMBER_MESSAGES.wrongCode, email);
  if (result === "too_many") return state("code", "error", MEMBER_MESSAGES.tooMany, email);
  if (result !== "ok") return state("code", "error", MEMBER_MESSAGES.unavailable, email);
  redirect("/members/password");
}

/**
 * My profile: only the bio and the four consent switches are read from the
 * form. The save goes live at once: the public pages that show people are
 * refreshed the same way as after an admin save (savePerson).
 */
export async function saveProfileAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const ctx = await getMemberContextForAction();
  if (ctx.state === "signed_out") return failed(MEMBER_MESSAGES.signedOut);
  if (ctx.state === "not_linked") return failed(MEMBER_MESSAGES.notLinked);
  if (ctx.state !== "member") return failed(MEMBER_MESSAGES.unavailable);

  const bio = text(fd, "bio").replace(/\r\n?/g, "\n").trim();
  if ([...bio].length > MEMBER_BIO_MAX) return failed(MEMBER_MESSAGES.checkForm, { bio: MEMBER_MESSAGES.bioTooLong });
  const on = (name: string) => fd.get(name) === "on";
  const input = {
    bio: bio || null,
    consentProfile: on("consent_profile"),
    consentPhoto: on("consent_photo"),
    consentPhone: on("consent_phone"),
    consentEmail: on("consent_email"),
  };
  let message: string = MEMBER_MESSAGES.saved;
  try {
    await ctx.data.updateMyProfile(input);
  } catch (e) {
    // Photo or profile cannot go off while the photo file is public (PT409), and
    // the database then refuses the whole save. Save the rest once more with those
    // two as they are now, so a bio, phone or email change is not lost.
    const { consentProfile, consentPhoto } = ctx.profile;
    const changesPhotoOrProfile = input.consentProfile !== consentProfile || input.consentPhoto !== consentPhoto;
    if (!(isMemberError(e) && e.code === "public_photo" && changesPhotoOrProfile)) return failed(memberErrorMessage(e));
    try {
      await ctx.data.updateMyProfile({ ...input, consentProfile, consentPhoto });
    } catch (again) {
      return failed(memberErrorMessage(again));
    }
    message = MEMBER_MESSAGES.savedExceptPhoto;
  }
  refreshPublic(CONTENT_TAGS.people, CONTENT_TAGS.testimonials);
  revalidatePath("/members");
  return done(message);
}

/** My profile: the member's own "Meeting reminder emails" switch (member_set_weekly_emails). */
export async function saveReminderEmailsAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const ctx = await getMemberContextForAction();
  if (ctx.state === "signed_out") return failed(MEMBER_MESSAGES.signedOut);
  if (ctx.state === "not_linked") return failed(MEMBER_MESSAGES.notLinked);
  if (ctx.state !== "member") return failed(MEMBER_MESSAGES.unavailable);
  const on = fd.get("weekly_emails") === "on";
  try {
    await ctx.data.setMyWeeklyEmails(on);
  } catch (e) {
    return failed(memberErrorMessage(e));
  }
  revalidatePath("/members");
  return done(on ? MEMBER_MESSAGES.remindersOn : MEMBER_MESSAGES.remindersOff);
}

/** My profile: the member's own birthday and anniversary (member_set_special_days). Never public, so no public page is refreshed. */
export async function saveSpecialDaysAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const ctx = await getMemberContextForAction();
  if (ctx.state === "signed_out") return failed(MEMBER_MESSAGES.signedOut);
  if (ctx.state === "not_linked") return failed(MEMBER_MESSAGES.notLinked);
  if (ctx.state !== "member") return failed(MEMBER_MESSAGES.unavailable);
  const parsed = parseSpecialDays(fd);
  if (!parsed.ok) return failed(MEMBER_MESSAGES.checkForm, parsed.fieldErrors);
  try {
    await ctx.data.setMySpecialDays(parsed.value);
  } catch (e) {
    return failed(memberErrorMessage(e));
  }
  revalidatePath("/members");
  return done(MEMBER_MESSAGES.datesSaved);
}

/** Table Topics questions: saves one question to the club's list (member_add_table_topics_question). Members only see it, so no public page is refreshed. */
export async function addQuestionAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const ctx = await getMemberContextForAction();
  if (ctx.state === "signed_out") return failed(MEMBER_MESSAGES.signedOut);
  if (ctx.state === "not_linked") return failed(MEMBER_MESSAGES.notLinked);
  if (ctx.state !== "member") return failed(MEMBER_MESSAGES.unavailable);
  const question = cleanQuestion(text(fd, "question"));
  if (!question) return failed(MEMBER_MESSAGES.checkForm, { question: MEMBER_MESSAGES.questionInvalid });
  try {
    await ctx.data.addTableTopicsQuestion(question);
  } catch (e) {
    return failed(memberErrorMessage(e));
  }
  revalidatePath("/members/table-topics");
  return done(MEMBER_MESSAGES.questionSaved);
}

/** Table Topics questions: removes the member's own question, or any for an admin (member_remove_table_topics_question). */
export async function removeQuestionAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const ctx = await getMemberContextForAction();
  if (ctx.state === "signed_out") return failed(MEMBER_MESSAGES.signedOut);
  if (ctx.state === "not_linked") return failed(MEMBER_MESSAGES.notLinked);
  if (ctx.state !== "member") return failed(MEMBER_MESSAGES.unavailable);
  const id = text(fd, "id");
  if (!isUuid(id)) return failed(MEMBER_MESSAGES.invalid);
  try {
    await ctx.data.removeTableTopicsQuestion(id);
  } catch (e) {
    return failed(memberErrorMessage(e));
  }
  revalidatePath("/members/table-topics");
  return done(MEMBER_MESSAGES.questionRemoved);
}

export async function signOutMemberAction(): Promise<void> {
  await signOut();
  redirect("/members/login?signed_out=1");
}

// Role booking on the website ------------------------------------------------

/** The signed-in member's data and the slot from the form, or the message to show. */
async function memberSlot(fd: FormData): Promise<{ data: MemberData; slotId: string } | AdminActionState> {
  const ctx = await getMemberContextForAction();
  if (ctx.state === "signed_out") return failed(MEMBER_MESSAGES.signedOut);
  if (ctx.state === "not_linked") return failed(MEMBER_MESSAGES.notLinked);
  if (ctx.state !== "member") return failed(MEMBER_MESSAGES.unavailable);
  const slotId = text(fd, "slot_id").trim();
  if (!isUuid(slotId)) return failed(MEMBER_MESSAGES.slotNotFound);
  return { data: ctx.data, slotId };
}

/** A booking change shows on the meeting page and My profile at once. */
function refreshBookings(): void {
  refreshPublic(CONTENT_TAGS.meetings);
  revalidatePath("/members");
}

/** Book an open slot (member_book_role checks the meeting, the one-role rule and that it is still open). */
export async function bookRoleAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const m = await memberSlot(fd);
  if ("status" in m) return m;
  try {
    await m.data.bookRole(m.slotId);
  } catch (e) {
    return failed(memberErrorMessage(e));
  }
  refreshBookings();
  return done(MEMBER_MESSAGES.booked);
}

/** Give back your own slot, until 24 hours before the meeting. */
export async function withdrawRoleAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const m = await memberSlot(fd);
  if ("status" in m) return m;
  try {
    await m.data.withdrawRole(m.slotId);
  } catch (e) {
    return failed(memberErrorMessage(e));
  }
  refreshBookings();
  return done(MEMBER_MESSAGES.withdrawn);
}

/** The details of your own role: only the fields its kind of role has are read. */
export async function saveRoleDetailsAction(_prev: AdminActionState, fd: FormData): Promise<AdminActionState> {
  const m = await memberSlot(fd);
  if ("status" in m) return m;
  let roleName: string | undefined;
  try {
    roleName = (await m.data.myRoles()).find((r) => r.slotId === m.slotId)?.roleName;
  } catch (e) {
    return failed(memberErrorMessage(e));
  }
  if (roleName === undefined) return failed(MEMBER_MESSAGES.notYourRole);
  const raw = Object.fromEntries([...fd.entries()].flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  const checked = validateRoleDetails(slotKind(roleName), raw);
  if (!checked.ok) return failed(MEMBER_MESSAGES.checkForm, checked.fieldErrors);
  try {
    await m.data.updateRoleDetails(m.slotId, checked.details);
  } catch (e) {
    return failed(memberErrorMessage(e));
  }
  refreshBookings();
  return done(MEMBER_MESSAGES.detailsSaved);
}
