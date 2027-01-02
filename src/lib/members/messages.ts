/** Every message the member pages show, in plain words. */
import { type MemberErrorCode, MEMBER_BIO_MAX, isMemberError } from "./types";

export const MEMBER_MESSAGES = {
  enterEmail: "Enter your email address, like name@example.com.",
  codeSent: "We sent a 6 digit code to your email. It can take a minute to arrive.",
  unknownEmail: "This email isn't set up for member login. Ask ExCom.",
  captcha: 'We could not confirm you are human. If you see a "Verify you are human" box, tick it, then press the button again.',
  humanCheck: 'Checking that you are human. If you see a "Verify you are human" box below, tick it. We carry on by ourselves after that.',
  enterPassword: "Enter your password.",
  wrongPassword: 'That email and password do not match. First time here, or forgot it? Tap "Set or reset my password" below.',
  passwordSaved: "Your password is saved. Use it with your email the next time you sign in.",
  passwordExpired: "For your safety this step works for 15 minutes only. Please get a new code.",
  samePassword: "That is already your password. Choose a different one.",
  weakPassword: "That password is too easy to guess. Choose a longer one.",
  tooMany: "Too many tries. Wait 15 minutes, then try again.",
  newCodeMayBeNeeded: "You may need to ask for a new code.",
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
  // Role booking on the website
  booked: "Booked. The role is yours.",
  withdrawn: "Withdrawn. The role is open again.",
  detailsSaved: "Saved. Your role details are updated.",
  slotNotFound: "This role can't be booked on the website. Ask the VPE.",
  justTaken: "Just taken. Someone booked this role a moment ago. Please pick another one.",
  alreadyHasRole: "You already have a role in this meeting",
  meetingStarted: "This meeting has started, so roles can't be changed here. Ask the VPE.",
  withdrawClosed: "The meeting is less than 24 hours away, so you can't withdraw here. Ask the VPE.",
  notYourRole: "That role isn't yours, so you can't change it.",
  // Birthday and anniversary
  datesSaved: "Saved. Only you and the club admins can see these dates.",
  // Table Topics questions
  questionSaved: "Saved. Your question is in the list.",
  questionRemoved: "Removed.",
  questionInvalid: "Write one question, up to 300 characters.",
  alreadySaved: "That question is already in the list.",
  // Weekly meeting emails
  remindersOn: "Saved. You will get the meeting reminder emails.",
  remindersOff: "Saved. You will not get the meeting reminder emails.",
} as const;

const BY_CODE: Record<MemberErrorCode, string> = {
  not_linked: MEMBER_MESSAGES.notLinked,
  public_photo: MEMBER_MESSAGES.publicPhoto,
  invalid: MEMBER_MESSAGES.invalid,
  signed_out: MEMBER_MESSAGES.signedOut,
  unavailable: MEMBER_MESSAGES.unavailable,
  slot_not_found: MEMBER_MESSAGES.slotNotFound,
  just_taken: MEMBER_MESSAGES.justTaken,
  already_has_role: MEMBER_MESSAGES.alreadyHasRole,
  meeting_started: MEMBER_MESSAGES.meetingStarted,
  withdraw_closed: MEMBER_MESSAGES.withdrawClosed,
  not_your_role: MEMBER_MESSAGES.notYourRole,
  already_saved: MEMBER_MESSAGES.alreadySaved,
};

export function memberErrorMessage(error: unknown): string {
  return isMemberError(error) ? BY_CODE[error.code] : MEMBER_MESSAGES.unavailable;
}
