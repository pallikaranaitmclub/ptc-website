/**
 * Placeholder seed data for the content getters in src/lib/content.
 * Only approved club facts live here. Anything not yet approved is marked
 * with isPlaceholder or isPendingConfirmation so it is easy to find.
 * Instants are ISO 8601 UTC. 10:30Z is 4:00 PM in India.
 */
import type { Celebration, Faq, Meeting, Milestone, SiteSettings, Testimonials } from "@/lib/content/types";

export const siteSettings: SiteSettings = {
  club: {
    name: "Pallikaranai Toastmasters Club",
    number: "28678120",
    district: "229",
    division: "C",
    area: "C05",
    charteredOn: "2024-10-01",
    city: "Chennai, India",
    mission:
      "We provide a supportive and positive learning experience in which members are empowered to develop communication and leadership skills, resulting in greater self-confidence and personal growth.",
  },
  schedule: {
    weekday: "Sunday",
    startTime: "4:00 PM",
    endTime: "6:00 PM",
    arriveBy: "3:45 PM",
    timeZoneLabel: "India time",
  },
  venue: {
    name: "Little Millennium Preschool, Pallikaranai",
    streetAddress: "9-29, 5th Cross Street, Kamakoti Nagar",
    locality: "Pallikaranai",
    city: "Chennai",
    postalCode: "600100",
    country: "IN",
  },
  contact: {
    name: "TM Guru R",
    role: "Vice President Membership",
    phoneDigits: "919159981834",
    phoneDisplay: "+91 91599 81834",
    whatsappDigits: "919159981834",
    whatsappMessage: "Hi, I would like to visit Pallikaranai Toastmasters Club as a guest.",
    isPlaceholder: false,
  },
  links: {
    toastmasters: "https://www.toastmasters.org",
    district: "https://district229.org/",
  },
  social: { facebook: null, instagram: null, linkedin: null, whatsappChannel: null, youtube: null },
  // Set by an admin in Settings, with the President's consent. Never filled in here.
  president: null,
};

export const meetings: Meeting[] = [
  {
    number: 104,
    startsAt: "2026-12-06T10:30:00.000Z",
    endsAt: "2026-12-06T12:30:00.000Z",
    theme: null,
  },
];

export const homeTestimonials: Testimonials = {
  isPlaceholder: true,
  items: [
    {
      name: "Priya Raman",
      quote: "Placeholder quote. A member's own words about their first meeting will go here.",
    },
    {
      name: "Arjun Menon",
      quote: "Placeholder quote. A member's own words about Table Topics will go here.",
    },
    {
      name: "Divya Natarajan",
      quote: "Placeholder quote. A member's own words about getting feedback will go here.",
    },
  ],
};

// The 100th Milestone Meeting. Date, time and page name are approved (2 Dec 2026).
// On 7 Dec 2026 the club moved it to 3:45 PM to 6:00 PM India time.
// Theme, agenda and chief guests are not announced yet, so they are placeholders.
export const celebration: Celebration = {
  title: "100th Milestone Meeting",
  meeting: {
    // Confirmed by the club on 2 Dec 2026: the 13 Dec meeting is #100 (it follows #104 on 6 Dec).
    // Must match the published meeting row in the database, which is what submit_rsvp checks.
    number: 100,
    isPendingConfirmation: false,
  },
  date: "2026-12-13",
  startsAt: "2026-12-13T10:15:00.000Z",
  endsAt: "2026-12-13T12:30:00.000Z",
  path: "/100",
  venueOverride: null,
  theme: { isPlaceholder: true, value: null },
  agenda: {
    isPlaceholder: true,
    items: [
      { time: null, title: null },
      { time: null, title: null },
      { time: null, title: null },
    ],
  },
  chiefGuests: {
    isPlaceholder: true,
    items: [
      { name: null, role: "Chief guest", bio: null },
      { name: null, role: "Chief guest", bio: null },
    ],
  },
  details: {
    isPlaceholder: true,
    agenda: "Agenda to be announced",
    chiefGuests: "Chief guests to be announced",
  },
  // Messages come only from the database, from leaders who agreed to be shown. Never invented here.
  leaderMessages: [],
};

// The club's journey until the database has milestones. Approved facts only:
// the charter, the two club contests held so far, and the 100th Milestone Meeting.
export const milestones: Milestone[] = [
  {
    id: "seed-charter",
    date: "2024-10-01",
    title: "Club chartered",
    body: "Pallikaranai Toastmasters Club was chartered in District 229, Division C, Area C05.",
    kind: "charter",
    meetingNumber: null,
  },
  {
    id: "seed-contest-67",
    date: "2026-02-22",
    title: "Club contests",
    body: "Held at Meeting #67.",
    kind: "contest",
    meetingNumber: 67,
  },
  {
    // The date is not approved yet: shown as "Date to be confirmed".
    id: "seed-contest-92",
    date: null,
    isPlaceholder: true,
    title: "Club Evaluation contest",
    body: "Held during Meeting #92.",
    kind: "contest",
    meetingNumber: 92,
  },
  {
    id: "seed-milestone-meeting",
    date: celebration.date,
    title: celebration.title,
    body: "Members, guests and friends are welcome to celebrate with us.",
    kind: "milestone",
    meetingNumber: celebration.meeting.number,
  },
];

// Questions for people new to Toastmasters, until the database has FAQs.
// Only two answers are approved; the rest are marked as placeholders.
export const faqs: Faq[] = [
  {
    id: "seed-what-happens",
    question: "What happens at a meeting?",
    answer: "Members give prepared speeches, take on impromptu Table Topics, and give each other feedback. Each meeting runs two hours.",
    isPlaceholder: false,
  },
  {
    id: "seed-when-where",
    question: "When and where do you meet?",
    answer: "Every Sunday, 4:00 PM to 6:00 PM, at Little Millennium Preschool, Pallikaranai. Please arrive by 3:45 PM.",
    isPlaceholder: false,
  },
  ...[
    "What is Toastmasters?",
    "Can I come as a guest?",
    "Do I have to speak?",
    "What does membership cost?",
    "How do I join?",
  ].map((question, i) => ({ id: `seed-placeholder-${i + 1}`, question, answer: null, isPlaceholder: true })),
];
