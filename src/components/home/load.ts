import { getCelebration, getHomeTestimonials, getNextMeeting, getSiteSettings } from "@/lib/content";
import type { Meeting, MeetingPoster } from "@/lib/content/types";
import { formatCalendarDate, formatInIndia } from "@/lib/datetime";
import { directionsUrl, fullAddress, mapEmbedUrl, telUrl, whatsappUrl } from "@/lib/links";

export type MeetingView = {
  label: string;
  date: string;
  time: string;
  theme: string;
  /** Only a consented, published poster (public_meetings). */
  poster: MeetingPoster | null;
};

function toMeetingView(meeting: Meeting): MeetingView {
  return {
    label: `Meeting #${meeting.number}`,
    date: formatInIndia(meeting.startsAt, "date"),
    time: formatInIndia(meeting.startsAt, "time", meeting.endsAt),
    theme: meeting.theme ?? "Theme to be announced",
    poster: meeting.poster ?? null,
  };
}

/** Everything the home page shows, read through the content getters. */
export async function loadHomeData() {
  const [settings, nextMeeting, testimonials, celebration] = await Promise.all([
    getSiteSettings(),
    getNextMeeting(),
    getHomeTestimonials(),
    getCelebration(),
  ]);
  const { schedule, venue, contact, club } = settings;
  return {
    settings,
    testimonials,
    nextMeeting: nextMeeting ? toMeetingView(nextMeeting) : null,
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
