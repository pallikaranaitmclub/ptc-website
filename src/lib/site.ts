const DEFAULT_SITE_URL = "http://localhost:3000";

/** The public origin of the site, from NEXT_PUBLIC_SITE_URL, without a trailing slash. */
export function siteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim() || DEFAULT_SITE_URL;
  const url = new URL(raw); // throws on a malformed value, so a bad deploy fails loudly
  return url.origin;
}
