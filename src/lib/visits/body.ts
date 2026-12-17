import { MAX_VISIT_BODY } from "./record";

/**
 * The most bytes of a beacon body read: MAX_VISIT_BODY characters, each up to
 * four UTF-8 bytes. handleVisit then checks the length in characters.
 */
export const MAX_VISIT_BODY_BYTES = MAX_VISIT_BODY * 4;

/**
 * The body as UTF-8 text, read chunk by chunk with a byte counter, or null as
 * soon as it passes maxBytes: the rest is never read and the stream is
 * cancelled. Content-Length is not trusted (it can be missing or wrong).
 */
export async function readBodyCapped(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<string | null> {
  if (!body) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}
