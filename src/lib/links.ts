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
