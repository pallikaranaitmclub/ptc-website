/**
 * The public recap of a past meeting (public_meeting_recap): roles, winners,
 * attendance counts and the word of the day, names masked by consent in the
 * database. Any failure, or no backend, is no recap, so the page simply
 * leaves the section out. Votes, check-ins and role changes are written by
 * doors that refresh no tag, so the recap relies on the short cache life
 * (PUBLIC_CACHE_LIFE); consent switches and meeting edits refresh it at once.
 */
import { cacheLife, cacheTag } from "next/cache";
import { recapFromJson } from "@/lib/recap/parse";
import type { MeetingRecap } from "@/lib/recap/types";
import { CONTENT_TAGS, PUBLIC_CACHE_LIFE } from "./cache";
import { readDoor } from "./read";

export async function getMeetingRecap(number: number): Promise<MeetingRecap | null> {
  "use cache";
  cacheLife(PUBLIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.people, CONTENT_TAGS.meetings);
  return recapFromJson(await readDoor("meeting_recap", (r) => r.publicMeetingRecap(number)));
}
