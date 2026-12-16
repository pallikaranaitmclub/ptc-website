/**
 * Decides in Proxy whether /meetings/<n> is a published meeting, so an
 * unknown or draft number gets a real 404 status. With Cache Components a
 * notFound() inside the page runs after the shell is sent and keeps a 200
 * (node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/loading.md,
 * "Status codes"), and the docs suggest checking in Proxy instead. The check
 * keeps the published numbers for up to a minute (the same as the public
 * pages) and asks again for a number it does not know at most every 10
 * seconds, so a meeting published a moment ago is found quickly and made-up
 * numbers cannot make a database call per request. When the numbers cannot
 * be read it answers null and the page decides (a 404 page with noindex).
 */

/** "105" -> 105. Letters, signs, leading zeros and very long numbers are never meeting numbers. */
export function parseMeetingNumber(raw: string): number | null {
  return /^[1-9]\d{0,5}$/.test(raw) ? Number(raw) : null;
}

export type MeetingGate = (number: number) => Promise<boolean | null>;

export type MeetingGateOptions = {
  /** How long the whole set of published numbers is kept, found or not (the public pages' minute). */
  ttlMs?: number;
  /** After a miss (or a failed read), the database is asked again at most this often. */
  missRefreshMs?: number;
  /** Numbers above the highest published number plus this are not found without asking. */
  aheadLimit?: number;
  now?: () => number;
};

/**
 * The published numbers are read as one set and kept for `ttlMs`, whatever
 * number was asked for. A number not in the set triggers a new read at most
 * once every `missRefreshMs` (a meeting published a moment ago is found within
 * that time), and requests that arrive together share one read. A number far
 * above the highest published one is not found straight away. So a flood of
 * made-up numbers costs at most one database call every 10 seconds.
 */
export function meetingGate(listNumbers: () => Promise<number[]>, options: MeetingGateOptions = {}): MeetingGate {
  const { ttlMs = 60_000, missRefreshMs = 10_000, aheadLimit = 1000, now = Date.now } = options;
  let cache: { at: number; numbers: Set<number>; highest: number } | null = null;
  let lastAttempt = Number.NEGATIVE_INFINITY;
  let inFlight: Promise<boolean> | null = null;

  /** One shared read; true when it worked. */
  function refresh(): Promise<boolean> {
    inFlight ??= (async () => {
      lastAttempt = now();
      try {
        const numbers = new Set(await listNumbers());
        cache = { at: now(), numbers, highest: Math.max(0, ...numbers) };
        return true;
      } catch {
        return false;
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  }

  const mayAskAgain = () => now() - lastAttempt >= missRefreshMs;

  return async (number) => {
    if (inFlight) await inFlight;
    if (!cache || now() - cache.at >= ttlMs) {
      // A stale set is still used while a recent read failed (database down).
      if (mayAskAgain()) await refresh();
      if (!cache) return null;
    }
    const known = cache!;
    if (known.numbers.has(number)) return true;
    if (number > known.highest + aheadLimit) return false;
    if (!mayAskAgain()) return false;
    await refresh();
    return cache!.numbers.has(number);
  };
}

export type NumberCheckOptions = { ttlMs?: number; maxEntries?: number; now?: () => number };

/**
 * A yes or no about one meeting number, kept for `ttlMs` (the public pages'
 * minute) per number, at most `maxEntries` numbers (the oldest go first). A
 * failed check answers null and is not kept. Used behind the meeting gate,
 * so only published numbers ever reach it.
 */
export function numberCheck(check: (number: number) => Promise<boolean>, options: NumberCheckOptions = {}): (number: number) => Promise<boolean | null> {
  const { ttlMs = 60_000, maxEntries = 500, now = Date.now } = options;
  const kept = new Map<number, { at: number; answer: boolean }>();
  return async (number) => {
    const hit = kept.get(number);
    if (hit && now() - hit.at < ttlMs) return hit.answer;
    let answer: boolean;
    try {
      answer = await check(number);
    } catch {
      return null;
    }
    kept.delete(number);
    kept.set(number, { at: now(), answer });
    while (kept.size > maxEntries) kept.delete(kept.keys().next().value!);
    return answer;
  };
}
