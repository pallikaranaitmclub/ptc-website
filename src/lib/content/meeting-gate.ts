/**
 * Decides in Proxy whether /meetings/<n> is a published meeting, so an
 * unknown or draft number gets a real 404 status. With Cache Components a
 * notFound() inside the page runs after the shell is sent and keeps a 200
 * (node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/loading.md,
 * "Status codes"), and the docs suggest checking in Proxy instead. The check
 * keeps the published numbers for up to a minute (the same as the public
 * pages) and asks again for a number it does not know, so a meeting published
 * a moment ago is found at once. When the numbers cannot be read it answers
 * null and the page decides (a 404 page with noindex).
 */

/** "105" -> 105. Letters, signs, leading zeros and very long numbers are never meeting numbers. */
export function parseMeetingNumber(raw: string): number | null {
  return /^[1-9]\d{0,5}$/.test(raw) ? Number(raw) : null;
}

export type MeetingGate = (number: number) => Promise<boolean | null>;

export function meetingGate(listNumbers: () => Promise<number[]>, ttlMs = 60_000, now: () => number = Date.now): MeetingGate {
  let cache: { at: number; numbers: Set<number> } | null = null;
  return async (number) => {
    if (cache && now() - cache.at < ttlMs && cache.numbers.has(number)) return true;
    try {
      const numbers = new Set(await listNumbers());
      cache = { at: now(), numbers };
      return numbers.has(number);
    } catch {
      return null;
    }
  };
}
