import { describe, expect, it } from "vitest";
import { MAX_VISIT_BODY_BYTES, readBodyCapped } from "./body";

/** A body that sends `chunks` chunks of `size` bytes, counting how many were pulled and whether it was cancelled. */
function counted(chunks: number, size: number) {
  const seen = { pulled: 0, cancelled: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (seen.pulled >= chunks) return controller.close();
      seen.pulled++;
      controller.enqueue(new Uint8Array(size).fill(0x61));
    },
    cancel() {
      seen.cancelled = true;
    },
  });
  return { stream, seen };
}

describe("readBodyCapped", () => {
  it("reads a small body whole, as UTF-8", async () => {
    const body = new Request("http://localhost/", { method: "POST", body: JSON.stringify({ p: "/visit", c: "தமிழ்" }) }).body;
    expect(await readBodyCapped(body, 100)).toBe('{"p":"/visit","c":"தமிழ்"}');
  });

  it("an empty or missing body is the empty string", async () => {
    expect(await readBodyCapped(null, 100)).toBe("");
    expect(await readBodyCapped(new Request("http://localhost/", { method: "POST", body: "" }).body, 100)).toBe("");
  });

  it("a body exactly at the cap is read; one byte over is refused", async () => {
    expect(await readBodyCapped(counted(1, 100).stream, 100)).toBe("a".repeat(100));
    expect(await readBodyCapped(counted(101, 1).stream, 100)).toBeNull();
  });

  it("stops reading past the cap and cancels the stream, whatever Content-Length says (none here)", async () => {
    const { stream, seen } = counted(10_000, 1024); // 10 MB if read whole
    expect(await readBodyCapped(stream, MAX_VISIT_BODY_BYTES)).toBeNull();
    expect(seen.pulled).toBeLessThanOrEqual(Math.ceil(MAX_VISIT_BODY_BYTES / 1024) + 2);
    expect(seen.cancelled).toBe(true);
  });

  it("the byte cap allows the largest beacon even in four-byte characters", () => {
    expect(MAX_VISIT_BODY_BYTES).toBeGreaterThanOrEqual(2048 * 4);
  });
});
