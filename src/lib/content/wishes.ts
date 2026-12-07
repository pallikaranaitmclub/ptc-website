import "server-only";
import { publicReader } from "@/lib/forms/reader";
import { formLog } from "@/lib/forms/log";
import { wishFromRow } from "./celebration";
import type { WishPage } from "./types";

export const WISHES_PER_PAGE = 20;
export const MAX_WISH_PAGE = 500;

/** "?page=2" -> 2. Anything else, including 0 or junk, is page 1. */
export function parseWishPage(value: string | string[] | undefined): number {
  const v = Array.isArray(value) ? value[0] : value;
  if (!v || !/^\d{1,4}$/.test(v)) return 1;
  return Math.min(Math.max(Number(v), 1), MAX_WISH_PAGE);
}

/**
 * Approved guestbook wishes, newest first, from public_guestbook(). Asks for
 * one extra row to know whether there is a next page. null when the wishes
 * cannot be read right now. Callers cache this ("use cache").
 */
export async function getWishPage(page: number, perPage = WISHES_PER_PAGE): Promise<WishPage | null> {
  const reader = publicReader();
  if (!reader) return null;
  try {
    const rows = await reader.publicGuestbook(perPage + 1, (page - 1) * perPage);
    return { page, perPage, wishes: rows.slice(0, perPage).map(wishFromRow), hasMore: rows.length > perPage };
  } catch {
    formLog("warn", "guestbook_read_failed", { form: "guestbook" });
    return null;
  }
}
