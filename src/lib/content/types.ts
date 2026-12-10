/** Shapes returned by the content getters. A later slice maps database rows onto these. */

export type Meeting = {
  number: number;
  /** Meeting kind from the database; the seed's meetings are regular. */
  kind?: "regular" | "milestone" | "contest";
  /** ISO 8601 UTC instant. */
  startsAt: string;
  /** ISO 8601 UTC instant. */
  endsAt: string;
  /** null until the theme is announced. */
  theme: string | null;
  /** The meeting's poster, only when it is consented, published and public. The seed's meetings have none. */
  poster?: MeetingPoster | null;
};

/** A meeting poster as pages show it. */
export type MeetingPoster = { src: string; alt: string };

export type SiteSettings = {
  club: {
    name: string;
    number: string;
    district: string;
    division: string;
    area: string;
    /** Calendar date, YYYY-MM-DD. */
    charteredOn: string;
    city: string;
    mission: string;
  };
  schedule: {
    weekday: string;
    /** Local India times, shown as written. */
    startTime: string;
    endTime: string;
    arriveBy: string;
    timeZoneLabel: string;
  };
  venue: {
    name: string;
    streetAddress: string;
    locality: string;
    city: string;
    postalCode: string;
    country: string;
  };
  contact: {
    /** The person guests can call or message. */
    name: string;
    role: string;
    /** Digits only, with country code, as wa.me and tel: expect. */
    phoneDigits: string;
    phoneDisplay: string;
    /** Digits for wa.me links. The contact phone unless a separate WhatsApp number is set. */
    whatsappDigits: string;
    whatsappMessage: string;
    /** True while the number is not an approved club number. */
    isPlaceholder: boolean;
  };
  links: {
    toastmasters: string;
    district: string;
  };
  /** Club pages on social media (https addresses), null when not set. */
  social: {
    facebook: string | null;
    instagram: string | null;
    linkedin: string | null;
    whatsappChannel: string | null;
    youtube: string | null;
  };
  /** "A message from our President": only with a message, a name and the President's consent (admin Settings); else null. */
  president: PresidentMessage | null;
};

/** Plain text; the message keeps its line breaks. */
export type PresidentMessage = { message: string; name: string };

export type Testimonial = {
  name: string;
  quote: string;
  /** "<bucket>/<file>" in public-media, only with photo consent; absent on placeholders. */
  photoPath?: string | null;
  /** The officer role the person holds in the newest term, e.g. "Immediate Past President"; null when none. */
  role?: string | null;
  /** The club's own line under the name, e.g. "Founding member"; null when none. */
  byline?: string | null;
};

export type Testimonials = {
  isPlaceholder: boolean;
  items: Testimonial[];
};

/** Something the club has not announced yet. The page shows it with a "To be announced" mark. */
export type MaybeAnnounced<T> = { isPlaceholder: boolean; value: T };

export type AgendaItem = {
  /** India time as written, e.g. "4:00 PM"; null until announced. */
  time: string | null;
  title: string | null;
  /** Who leads this part, e.g. a role or a name; optional. */
  who?: string | null;
};

export type ChiefGuest = {
  name: string | null;
  role: string;
  bio: string | null;
  /** Shown only when the person agreed (the read door masks it otherwise). */
  phone?: string | null;
  email?: string | null;
};

/**
 * A leader's message for a meeting (meeting_guests.message), already masked by
 * the read door: only people who agreed to be shown, the photo only with photo
 * consent. Plain text; the message keeps its line breaks.
 */
export type LeaderMessage = {
  name: string;
  /** Their role at the meeting, e.g. District Director. */
  role: string;
  message: string;
  /** "<bucket>/<file>" in public-media, only with photo consent. */
  photoPath: string | null;
};

export type Celebration = {
  title: string;
  /** The meeting row the RSVPs belong to (submit_rsvp takes its number). */
  meeting: {
    number: number;
    /** True until the club confirms the number. */
    isPendingConfirmation: boolean;
  };
  /** Calendar date, YYYY-MM-DD, in India. */
  date: string;
  /** ISO 8601 UTC instants. */
  startsAt: string;
  endsAt: string;
  path: string;
  /** null means the usual venue from the site settings. */
  venueOverride: string | null;
  theme: { isPlaceholder: boolean; value: string | null };
  agenda: { isPlaceholder: boolean; items: AgendaItem[] };
  chiefGuests: { isPlaceholder: boolean; items: ChiefGuest[] };
  /** "Messages from our leaders": chief guests who sent a message. Empty means the section is not shown. */
  leaderMessages: LeaderMessage[];
  /** Agenda and chief guests are not announced yet. Short lines for the home page. */
  details: {
    isPlaceholder: boolean;
    agenda: string;
    chiefGuests: string;
  };
};

/** An approved guestbook wish, ready to show. */
export type Wish = {
  id: string;
  name: string;
  relation: string | null;
  /** Plain text with line breaks; never HTML. */
  message: string;
  /** ISO 8601 UTC instant. */
  createdAt: string;
};

export type WishPage = {
  page: number;
  perPage: number;
  wishes: Wish[];
  hasMore: boolean;
};

/** One part of a meeting's agenda as the read door returns it. Empty strings mean "not given". */
export type MeetingAgendaRow = { time: string; item: string; who: string };

/** One published meeting with what its recap page shows. */
export type MeetingDetail = Meeting & {
  title: string;
  /** null means the usual venue from the site settings. */
  venueOverride: string | null;
  agenda: MeetingAgendaRow[];
  /** Plain text with line breaks; never HTML. */
  recap: string | null;
  /** Messages from this meeting's chief guests who agreed to be shown. */
  leaderMessages: LeaderMessage[];
};

export type AwardCategory = "meeting_award" | "contest" | "pathways";

/** A published award of a person who agreed to be shown. */
export type Award = {
  id: string;
  personName: string;
  category: AwardCategory;
  title: string;
  /** Calendar date, YYYY-MM-DD. */
  awardedOn: string;
  /** Only when the meeting is published. */
  meetingNumber: number | null;
};

/** One entry of the club's journey. */
export type Milestone = {
  id: string;
  /** Calendar date in India, YYYY-MM-DD; null while the date is not confirmed (seed only). */
  date: string | null;
  /** The date is not confirmed yet: the page shows "Date to be confirmed". */
  isPlaceholder?: boolean;
  title: string;
  body: string | null;
  /** charter, contest, milestone or other. */
  kind: string;
  meetingNumber: number | null;
};

export type Faq = {
  id: string;
  question: string;
  /** null while the answer is not written yet (a placeholder). */
  answer: string | null;
  isPlaceholder: boolean;
};

/** One officer of a term, already masked by the read door. */
export type Officer = {
  role: string;
  name: string;
  /** "<bucket>/<file>" in public-media, only with photo consent. */
  photoPath: string | null;
  phone: string | null;
  email: string | null;
  sortOrder: number;
  /** A few lines from the officer about the role, plain text with line breaks; null when none. */
  note: string | null;
};

export type OfficerTerm = { termLabel: string; officers: Officer[] };
