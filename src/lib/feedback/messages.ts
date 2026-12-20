import { isRoomError, FEEDBACK_LIMITS } from "./types";

/** The words of the room (/m/<code>) and the host screen. Plain, short, no database text. */
export const ROOM_MESSAGES = {
  notActive: "This link is not active.",
  votingSoon: "Voting opens soon",
  votingClosed: "Voting is closed",
  membersOnly: "Only members can vote at this meeting.",
  feedbackSoon: "Feedback slips and ratings open on the meeting day.",
  voted: "Vote saved. You can change it until voting closes.",
  slipSent: "Thank you. Your slip is with the speaker. You can write to the next speaker now.",
  rated: "Thank you for rating the meeting. Send it again to change your rating.",
  noSpeakers: "No speakers to write to yet. The Toastmaster of the Day adds them.",
  unavailable: "Sorry, this is not working right now. Please try again.",
  rateLimited: "Please try again in a few minutes.",
  turnstile: "We could not check that you are a person. Please try again.",
  turnstileNotReady: "The spam check is still loading. Please wait a moment and try again.",
  signedOut: "Please sign in again.",
  notLinked: "Your login is not linked to a member yet. Please ask the club's VP Education.",
  chooseSpeaker: "Please choose the speaker.",
  fixBoxes: "Please fix the boxes marked below.",
  writeSomething: "Please write what worked well or one thing to try next time.",
  slipTooLong: `Please keep each answer to ${FEEDBACK_LIMITS.slipText} characters or fewer.`,
  ratingTooLong: `Please keep each answer to ${FEEDBACK_LIMITS.ratingText} characters or fewer.`,
  nameTooLong: `Please keep your name to ${FEEDBACK_LIMITS.name} characters or fewer.`,
  chooseStars: "Please choose 1 to 5 stars.",
  chooseComeAgain: "Please choose yes, maybe or no.",
  chooseName: "Please choose one of the names listed.",
  hiddenCharacters: "Please remove any special characters and try again.",
  // Host screen
  notHost: "Only this meeting's Toastmaster of the Day or an admin can run its vote.",
  meetingNotFound: "That meeting was not found.",
  candidateNotFound: "That name was not found. Please reload the page.",
  votingStarted: "Names can only change before voting opens.",
  duplicate: "That name is already in this category.",
  autoClosed: "Voting closes 4 hours after the meeting starts, so it cannot open again.",
  closedForGood: "Voting has closed and cannot open again.",
  closedByItself: "Voting closed by itself 4 hours after the start.",
  tooEarly: "Voting can open on the meeting day.",
  noCandidates: "Add at least one name before opening the vote.",
  notClosed: "Close voting before saving a winner.",
  roomClosed: "Winners can be saved up to 7 days after the meeting. Please ask an admin.",
  votingNotOpen: "Voting is not open right now.",
  candidateName: `Please enter a name of up to ${FEEDBACK_LIMITS.name} characters.`,
  feedbackClosed: "Feedback slips and ratings open on the meeting day.",
} as const;

function fieldMessage(detail: string | null): string {
  switch (detail) {
    case "candidate_id":
    case "category":
      return ROOM_MESSAGES.chooseName;
    case "target_id":
      return ROOM_MESSAGES.chooseSpeaker;
    case "went_well":
    case "try_next":
      return ROOM_MESSAGES.slipTooLong;
    case "feedback":
      return ROOM_MESSAGES.writeSomething;
    case "enjoyed":
    case "improve":
      return ROOM_MESSAGES.ratingTooLong;
    case "writer_name":
      return ROOM_MESSAGES.nameTooLong;
    case "stars":
      return ROOM_MESSAGES.chooseStars;
    case "come_again":
      return ROOM_MESSAGES.chooseComeAgain;
    case "name":
      return ROOM_MESSAGES.candidateName;
    default:
      return ROOM_MESSAGES.unavailable;
  }
}

/** What a guest or member sees on /m/<code> when a door refuses. */
export function roomErrorMessage(error: unknown): string {
  if (!isRoomError(error)) return ROOM_MESSAGES.unavailable;
  switch (error.reason) {
    case "room_not_found":
      return ROOM_MESSAGES.notActive;
    case "room_not_open":
      return ROOM_MESSAGES.feedbackClosed;
    case "voting_not_open":
      return ROOM_MESSAGES.votingNotOpen;
    case "members_only":
      return ROOM_MESSAGES.membersOnly;
    case "rate_limited":
      return ROOM_MESSAGES.rateLimited;
    case "signed_out":
      return ROOM_MESSAGES.signedOut;
    case "no_linked_person":
      return ROOM_MESSAGES.notLinked;
    case "invalid_input":
      return fieldMessage(error.detail);
    default:
      return hostOnly(error.reason) ?? ROOM_MESSAGES.unavailable;
  }
}

function hostOnly(reason: string): string | null {
  switch (reason) {
    case "not_room_host":
      return ROOM_MESSAGES.notHost;
    case "meeting_not_found":
      return ROOM_MESSAGES.meetingNotFound;
    case "candidate_not_found":
      return ROOM_MESSAGES.candidateNotFound;
    case "voting_started":
      return ROOM_MESSAGES.votingStarted;
    case "duplicate_candidate":
      return ROOM_MESSAGES.duplicate;
    case "voting_auto_closed":
      return ROOM_MESSAGES.autoClosed;
    case "voting_closed":
      return ROOM_MESSAGES.closedForGood;
    case "too_early":
      return ROOM_MESSAGES.tooEarly;
    case "no_candidates":
      return ROOM_MESSAGES.noCandidates;
    case "voting_not_closed":
      return ROOM_MESSAGES.notClosed;
    case "room_closed":
      return ROOM_MESSAGES.roomClosed;
    default:
      return null;
  }
}

/** What the TMOD or admin sees on the host screen when a door refuses. */
export function hostErrorMessage(error: unknown): string {
  if (!isRoomError(error)) return ROOM_MESSAGES.unavailable;
  return hostOnly(error.reason) ?? roomErrorMessage(error);
}
