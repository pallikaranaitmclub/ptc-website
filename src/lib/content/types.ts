/** Shapes returned by the content getters. A later slice maps database rows onto these. */

export type Meeting = {
  number: number;
  /** ISO 8601 UTC instant. */
  startsAt: string;
  /** ISO 8601 UTC instant. */
  endsAt: string;
  /** null until the theme is announced. */
  theme: string | null;
};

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
    whatsappMessage: string;
    /** True while the number is not an approved club number. */
    isPlaceholder: boolean;
  };
  links: {
    toastmasters: string;
    district: string;
  };
};

export type Testimonial = {
  name: string;
  quote: string;
};

export type Testimonials = {
  isPlaceholder: boolean;
  items: Testimonial[];
};

export type Celebration = {
  title: string;
  /** Calendar date, YYYY-MM-DD, in India. */
  date: string;
  path: string;
  /** Agenda and chief guests are not announced yet. */
  details: {
    isPlaceholder: boolean;
    agenda: string;
    chiefGuests: string;
  };
};
