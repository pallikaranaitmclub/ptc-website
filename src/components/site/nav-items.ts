/** The main menu: four primary links, the rest under "More" (and in the footer). */
export const NAV_ITEMS = [
  { href: "/", label: "Home" },
  { href: "/visit", label: "Visit" },
  { href: "/meetings", label: "Meetings" },
  { href: "/members/login", label: "Member login" },
] as const;

export const MORE_ITEMS = [
  { href: "/new-to-toastmasters", label: "New to Toastmasters" },
  { href: "/table-topics", label: "Table Topics practice" },
  { href: "/journey", label: "Our journey" },
  { href: "/wall-of-fame", label: "Wall of Fame" },
  { href: "/testimonials", label: "What members say" },
  { href: "/excom", label: "Our ExCom" },
  { href: "/gallery", label: "Photo gallery" },
  { href: "/newsletter", label: "Newsletter" },
  { href: "/guestbook", label: "Guestbook" },
  { href: "/contact", label: "Contact" },
] as const;

/** The footer's "Club pages": every public page but Home. Member login sits under its "Useful links". */
export const FOOTER_ITEMS = [
  { href: "/100", label: "100th Milestone Meeting" },
  ...NAV_ITEMS.filter((item) => item.href !== "/" && item.href !== "/members/login"),
  ...MORE_ITEMS,
];
