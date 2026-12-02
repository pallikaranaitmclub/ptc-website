import { formLog } from "@/lib/forms/log";
import { publicReader, type PublicReader } from "@/lib/forms/reader";

/** Runs a read door; null when there is no backend or the read fails (logged by name only). */
export async function readDoor<T>(what: string, read: (r: PublicReader) => Promise<T>): Promise<T | null> {
  const reader = publicReader();
  if (!reader) return null;
  try {
    return await read(reader);
  } catch {
    formLog("warn", "content_read_failed", { what });
    return null;
  }
}
