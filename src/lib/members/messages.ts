/** Every message the member pages show, in plain words. */
import { type MemberErrorCode, MEMBER_BIO_MAX, isMemberError } from "./types";

export const MEMBER_MESSAGES = {
  enterEmail: "Enter your email address, like name@example.com.",
  codeSent: "We sent a 6 digit code to your email. It can take a minute to arrive.",
  unknownEmail: "This email isn't set up for member login. Ask ExCom.",
  captcha: "The spam check is not finished. Please wait a moment and press the button again.",
  tooMany: "Too many tries. Please wait a few minutes and try again.",
  unavailable: "Sorry, this is not working right now. Please try again in a few minutes.",
  enterCode: "Enter the 6 digit code from the email.",
  wrongCode: "That code is wrong or has expired. Check the latest email, or ask for a new code.",
  startAgain: "Please enter your email again to get a new code.",
  notLinked: "Your login isn't linked to a member profile yet. Ask ExCom.",
  signedOut: "Please sign in again.",
  signedOutDone: "You are signed out.",
  saved: "Saved. Your changes are on the website now.",
  bioTooLong: `Keep your bio to ${MEMBER_BIO_MAX.toLocaleString("en-IN")} characters or fewer.`,
  checkForm: "Please fix the marked field and try again.",
  savedExceptPhoto:
    "Your bio, phone and email choices are saved. Your photo is on the website, so photo and profile could not be switched off. Ask ExCom to take the photo down, then switch them off here.",
  publicPhoto: "Your photo is on the website, so photo and profile can't be switched off here yet. Ask ExCom to take the photo down first, then try again.",
  invalid: "Something in the form was not accepted. Please check it and try again.",
} as const;

const BY_CODE: Record<MemberErrorCode, string> = {
  not_linked: MEMBER_MESSAGES.notLinked,
  public_photo: MEMBER_MESSAGES.publicPhoto,
  invalid: MEMBER_MESSAGES.invalid,
  signed_out: MEMBER_MESSAGES.signedOut,
  unavailable: MEMBER_MESSAGES.unavailable,
};

export function memberErrorMessage(error: unknown): string {
  return isMemberError(error) ? BY_CODE[error.code] : MEMBER_MESSAGES.unavailable;
}
