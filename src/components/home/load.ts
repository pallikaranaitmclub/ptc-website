import { getCelebration, getHomeTestimonials, getNextMeeting, getSiteSettings } from "@/lib/content";
import { getExcom, presidentPortrait, testimonialRoles } from "@/lib/content/club";
import { arriveByForMeeting, arriveByForSchedule } from "@/lib/celebration/wording";
import type { Meeting, MeetingPoster, SiteSettings } from "@/lib/content/types";
import { formatCalendarDate, formatInIndia } from "@/lib/datetime";
import { directionsUrl, fullAddress, mapEmbedUrl, telUrl, whatsappUrl } from "@/lib/links";

export type MeetingView = {
  label: string;
  date: string;
  time: string;
  theme: string;
  /** "3:45 PM" only when it is earlier than this meeting's own start, else null. */
  arriveBy: string | null;
  /** Only a consented, published poster (public_meetings). */
  poster: MeetingPoster | null;
};

/** The meeting's own times; the arrive-by time follows the rule /100 uses (src/lib/celebration/wording.ts). */
export function toMeetingView(meeting: Meeting, settings: SiteSettings): MeetingView {
  return {
    label: `Meeting #${meeting.number}`,
    date: formatInIndia(meeting.startsAt, "date"),
    time: formatInIndia(meeting.startsAt, "time", meeting.endsAt),
    theme: meeting.theme ?? "Theme to be announced",
    arriveBy: arriveByForMeeting(settings.schedule.arriveBy, meeting.startsAt),
    poster: meeting.poster ?? null,
  };
}

/** Everything the home page shows, read through the content getters. */
export async function loadHomeData() {
  const [settings, nextMeeting, testimonials, celebration, excom] = await Promise.all([
    getSiteSettings(),
    getNextMeeting(),
    getHomeTestimonials(),
    getCelebration(),
    getExcom(),
  ]);
  const { schedule, venue, contact, club } = settings;
  return {
    settings,
    /** The President's photo for "A message from our President" (newest term, with their consent); null shows the message alone. */
    presidentPortrait: presidentPortrait(excom, club.name, settings.president?.name),
    testimonials: testimonialRoles(testimonials, excom),
    nextMeeting: nextMeeting ? toMeetingView(nextMeeting, settings) : null,
    /** For the card when no meeting is posted: the arrive-by time against the weekly start. */
    scheduleArriveBy: arriveByForSchedule(schedule.arriveBy, schedule.startTime),
    celebration: { ...celebration, dateLabel: formatCalendarDate(celebration.date) },
    scheduleTime: `${schedule.startTime} to ${schedule.endTime}`,
    charteredLabel: formatCalendarDate(club.charteredOn, "dayMonthYear"),
    charteredMonth: formatCalendarDate(club.charteredOn, "monthYear"),
    address: fullAddress(venue),
    mapEmbedUrl: mapEmbedUrl(venue),
    directionsUrl: directionsUrl(venue),
    whatsappUrl: whatsappUrl(contact.whatsappDigits, contact.whatsappMessage),
    telUrl: telUrl(contact.phoneDigits),
  };
}

export type HomeData = Awaited<ReturnType<typeof loadHomeData>>;
