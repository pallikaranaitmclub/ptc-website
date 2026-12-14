"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { done, failed, type AdminActionState } from "@/lib/admin/action-state";
import { signOut } from "@/lib/admin/auth";
import { refreshPublic } from "@/lib/admin/revalidate";
import { isEmail } from "@/lib/admin/validate";
import { CONTENT_TAGS } from "@/lib/content/cache";
import type { MemberLoginState } from "@/lib/members/login-state";
import { getMemberContextForAction, requestMemberCode, verifyMemberCode } from "@/lib/members/auth";
import { MEMBER_MESSAGES, memberErrorMessage } from "@/lib/members/messages";
import { isMemberError, MEMBER_BIO_MAX } from "@/lib/members/types";

/** Member sign-in with an emailed code, My profile save and sign out. There is no sign-up. */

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

/** Step 1: the email and the Turnstile token (src/components/forms/Turnstile.tsx puts it in cf-turnstile-response). */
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

/** Step 2: the 6 digit code (spaces are ignored). A right code signs in and opens My profile. */
export async function verifyCodeAction(_prev: MemberLoginState, fd: FormData): Promise<MemberLoginState> {
  const email = text(fd, "email").trim();
  if (!isEmail(email)) return state("email", "error", MEMBER_MESSAGES.startAgain, "");
  const code = text(fd, "code").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) return state("code", "error", MEMBER_MESSAGES.checkForm, email, { code: MEMBER_MESSAGES.enterCode });
  const result = await verifyMemberCode(email, code);
  if (result === "invalid") return state("code", "error", MEMBER_MESSAGES.wrongCode, email);
  if (result === "too_many") return state("code", "error", MEMBER_MESSAGES.tooMany, email);
  if (result !== "ok") return state("code", "error", MEMBER_MESSAGES.unavailable, email);
  redirect("/members");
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

export async function signOutMemberAction(): Promise<void> {
  await signOut();
  redirect("/members/login?signed_out=1");
}
