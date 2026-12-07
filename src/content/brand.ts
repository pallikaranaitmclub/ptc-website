/**
 * Toastmasters brand statements and fixed club identity.
 *
 * The two footer statements are required by Toastmasters International and
 * must appear word for word on every page. Never reword them. This is the
 * only place they are defined.
 */

export const FOOTER_STATEMENT_1 =
  'Toastmasters International® owns all Toastmasters trademarks and copyrights, including "Toastmaster," "Toastmasters," "Toastmasters International," and the "official emblem". All club, Area, Division, District, and region websites and social media channels are authorized to use these marks in the form and manner prescribed by the Toastmasters International Board of Directors. Information, photos, and all other materials posted are for the sole use of Toastmasters\' members, for Toastmasters business only. It is not to be used for solicitation or distribution of non-Toastmasters material or information.';

export const FOOTER_STATEMENT_2 =
  "The information on this website is for the sole use of Toastmasters' members, for Toastmasters business only. It is not to be used for solicitation and distribution of non-Toastmasters material or information.";

export const FOOTER_STATEMENTS = [FOOTER_STATEMENT_1, FOOTER_STATEMENT_2] as const;

/** The only tagline the brand rules allow. */
export const TAGLINE = "Where Leaders Are Made";

/** Official logo files in public/brand. Render them as they are. */
export const LOGO = {
  color: { src: "/brand/ToastmastersLogoColor.svg", width: 434.6, height: 360.1 },
  white: { src: "/brand/ToastmastersLogoWhite.svg", width: 99.2, height: 82.45 },
  alt: "Toastmasters International",
} as const;
