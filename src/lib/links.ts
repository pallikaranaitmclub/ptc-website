import type { SiteSettings } from "@/lib/content/types";

type Venue = Pick<SiteSettings["venue"], "streetAddress" | "locality" | "city" | "postalCode">;

function assertDigits(number: string): void {
  if (!/^\d{8,15}$/.test(number)) {
    throw new Error(`Phone number must be digits only with country code, got "${number}"`);
  }
}

export function fullAddress(venue: Venue): string {
  return `${venue.streetAddress}, ${venue.locality}, ${venue.city} ${venue.postalCode}`;
}

export function whatsappUrl(number: string, message: string): string {
  assertDigits(number);
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

export function telUrl(number: string): string {
  assertDigits(number);
  return `tel:+${number}`;
}

export function mapEmbedUrl(venue: Venue): string {
  return `https://www.google.com/maps?q=${encodeURIComponent(fullAddress(venue))}&output=embed`;
}

export function directionsUrl(venue: Venue): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(fullAddress(venue))}`;
}

/** A WhatsApp share link with no recipient: the visitor picks a chat. https://faq.whatsapp.com/5913398998672934 */
export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/**
 * A WhatsApp share link on api.whatsapp.com, with no recipient. The role board
 * uses it because wa.me links broke emojis in shared messages for the club.
 * https://faq.whatsapp.com/5913398998672934
 */
export function whatsappSendUrl(text: string): string {
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
}

/**
 * The public address of a file in the public-media bucket, from a path the
 * read doors return ("public-media/<file>", only with consent). null without a
 * Supabase URL or for any other path.
 * https://supabase.com/docs/guides/storage/serving/downloads#public-buckets
 */
export function publicMediaUrl(path: string | null, supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL): string | null {
  if (!path || !path.startsWith("public-media/") || path.includes("..")) return null;
  const base = supabaseUrl?.trim().replace(/\/+$/, "");
  if (!base || !/^https:\/\//.test(base)) return null;
  return `${base}/storage/v1/object/public/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** "+91 90000 00000" -> "tel:+919000000000"; null when it has too few digits. */
export function telFromDisplay(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return phone.trim().startsWith("+") ? `tel:+${digits}` : `tel:${digits}`;
}
