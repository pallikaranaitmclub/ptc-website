/** Every message the admin screens show, in plain words. */
import { isAdminError } from "./types";

export const ADMIN_MESSAGES = {
  notAdmin: "Your account is not an admin. Ask a club admin to add you.",
  signedOut: "Please sign in again.",
  notConfigured: "The admin area is not set up yet. Ask the person who looks after the website.",
  unavailable: "Sorry, this is not working right now. Please try again in a few minutes.",
  wrongPassword: "That email and password do not match. Please check them and try again.",
  tooManyTries: "Too many tries. Please wait a few minutes and try again.",
  resetSent: "If that email has an account, we sent a link. Open it on this device to choose a new password.",
  signedOutDone: "You are signed out.",
  checkForm: "Please fix the marked fields and try again.",
} as const;

/** A plain-words message for anything an admin data call threw. */
export function adminErrorMessage(error: unknown): string {
  if (!isAdminError(error)) return ADMIN_MESSAGES.unavailable;
  switch (error.code) {
    case "not_allowed":
      return ADMIN_MESSAGES.notAdmin;
    case "duplicate":
      if (error.detail === "number") return "Another meeting already has this number. Use a different number.";
      if (error.detail === "user_id") return "That person is already an admin.";
      return "That is already saved.";
    case "invalid":
      return "The database did not accept something in this form. Please check the values and try again.";
    case "last_admin":
      return "You cannot remove the last admin. Add another admin first.";
    case "not_found":
      if (error.detail === "reference" || error.detail === "user") {
        return "No login was found with that user ID. The website owner must invite the person first.";
      }
      if (error.detail === "person") return "One of the chief guests is no longer on the People list. Choose again.";
      return "That item was not found. It may have been removed. Please reload the page.";
    case "public_file":
      return "This person's photo is on the public website. Move or delete the public file first.";
    default:
      return ADMIN_MESSAGES.unavailable;
  }
}
