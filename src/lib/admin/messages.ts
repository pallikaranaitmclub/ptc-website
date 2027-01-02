/** Every message the admin screens show, in plain words. */
import { isAdminError } from "./types";

export const ADMIN_MESSAGES = {
  notAdmin: "Your account is not an admin. Ask a club admin to add you.",
  signedOut: "Please sign in again.",
  notConfigured: "The admin area is not set up yet. Ask the person who looks after the website.",
  unavailable: "Sorry, this is not working right now. Please try again in a few minutes.",
  wrongPassword: "That email and password do not match. Please check them and try again.",
  tooManyTries: "Too many tries. Wait 15 minutes, then try again.",
  newLinkMayBeNeeded: "You may need to ask for a new link.",
  resetSent: "If that email has an account, we sent a link. Open it on this device to choose a new password.",
  signedOutDone: "You are signed out.",
  passwordSaved: "Your new password is saved. Sign in with it now.",
  needsPassword: "You are signed in without your admin password (for example with a member email code). The admin pages need your admin password: sign out, then sign in with your email and password.",
  checkForm: "Please fix the marked fields and try again.",
  captcha: "The spam check is not finished. Please wait a moment and press the button again.",
  linkExpired: "This link has expired. Ask for a new one.",
  noConfirmedUser: "That email has no confirmed account yet. Ask them to accept the invite first.",
  enterEmail: "Enter an email address like name@example.com.",
  // Two-step sign-in
  needsSecondStep: "Enter the 6 digit code from your authenticator app to use the admin pages.",
  needsSetup: "Set up two-step sign-in to use the admin pages.",
  awaitingConfirmation: "Ask another admin to confirm your two-step sign-in",
  wrongCode: "That code is not right. Check the app and try again.",
  enterCode: "Enter the 6 digit code from your authenticator app.",
  appCodeFirst: "Enter the code from your authenticator app first.",
  twoStepOn: "Two-step sign-in is on for your login",
  twoStepNotAvailable: "Two-step sign-in is not available yet. The website owner is still setting it up. Your admin pages work as before.",
  adminsOnly: "This page is for admins.",
  needsSetupFirst: "Set up two-step sign-in to use the admin pages. After that, another admin confirms you on the Team page.",
  lostPhone: "Lost or changed your phone? Ask the website owner to reset your two-step sign-in.",
  setUpNotice: "It will soon be required.",
  setUpLink: "Set up two-step sign-in",
  startAgain: "That did not work. Please start setting up again.",
} as const;

/** At most one published poster per meeting (photos_one_published_poster). */
export const ONE_POSTER = "This meeting already has a poster on the website. Unpublish that poster first, then publish this one.";

/** people.t360_name is unique (ignoring case and extra spaces). */
export const T360_NAME_TAKEN = "Another person already has this name in T360. Each name in T360 can belong to one person only.";

/** A plain-words message for anything an admin data call threw. */
export function adminErrorMessage(error: unknown): string {
  if (!isAdminError(error)) return ADMIN_MESSAGES.unavailable;
  switch (error.code) {
    case "not_allowed":
      return ADMIN_MESSAGES.notAdmin;
    case "duplicate":
      if (error.detail === "number") return "Another meeting already has this number. Use a different number.";
      if (error.detail === "poster") return ONE_POSTER;
      if (error.detail === "t360_name") return T360_NAME_TAKEN;
      if (error.detail === "role_name") return "This meeting already has a role with that name.";
      return "That is already saved.";
    case "invalid":
      if (error.detail === "slot_booked") return "Only an open role can be removed. Clear it first.";
      if (error.detail === "site_bookings_exist") return "Roles are booked on the website for this meeting. Clear those bookings first, then switch back to T360.";
      return "The database did not accept something in this form. Please check the values and try again.";
    case "last_admin":
      if (error.detail === "confirmed") return "At least one admin with two-step sign-in must remain. Confirm another admin first.";
      return "You cannot remove the last admin. Add another admin first.";
    case "second_step":
      if (error.detail === "needs_two_confirmed_admins") return "Needs 2 admins with two-step sign-in.";
      if (error.detail === "second_step_not_set_up") return "They have not set up two-step sign-in yet. Ask them to set it up first.";
      if (error.detail === "second_step_older_than_admin") return "The authenticator app was set up before this login became an admin. Ask them to set it up again.";
      return ADMIN_MESSAGES.unavailable;
    case "not_found":
      if (error.detail === "no_confirmed_user") return ADMIN_MESSAGES.noConfirmedUser;
      if (error.detail === "file") return "That file was not found. It may have been removed. Please reload the page.";
      if (error.detail === "person") return "One of the chief guests is no longer on the People list. Choose again.";
      if (error.detail === "admin") return "That admin was not found. Please reload the page.";
      return "That item was not found. It may have been removed. Please reload the page.";
    case "public_file":
      if (error.detail === "photo") return "This photo is still on the public website, so it was not changed. Reload the page and try again.";
      if (error.detail === "newsletter") return "This issue's files are still on the public website, so it was not changed. Reload the page and try again.";
      return "This person's photo is on the public website. Move or delete the public file first.";
    case "storage_refused":
      return "The website would not make this file public. Check that the consent box is ticked (or the issue is published) and try again.";
    default:
      return ADMIN_MESSAGES.unavailable;
  }
}
