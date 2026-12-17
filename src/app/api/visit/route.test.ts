import { describe, expect, it } from "vitest";
import { MAX_VISIT_BODY_BYTES } from "@/lib/visits/body";
import { POST } from "./route";

describe("POST /api/visit", () => {
  it("always answers 204 with no body, whatever it is sent (AC9)", async () => {
    for (const body of ["", "not json", JSON.stringify({ p: "/visit", r: "", w: 390, l: 1 }), "x".repeat(100_000)]) {
      const res = await POST(new Request("http://localhost/api/visit", { method: "POST", body, headers: { "user-agent": "Mozilla/5.0" } }));
      expect(res.status).toBe(204);
      expect(await res.text()).toBe("");
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("stops reading a streamed body with no Content-Length past the cap, and still answers 204", async () => {
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        if (pulled > 100_000) return controller.close();
        controller.enqueue(new Uint8Array(1024).fill(0x61));
      },
    });
    const res = await POST(
      new Request("http://localhost/api/visit", { method: "POST", body, duplex: "half", headers: { "user-agent": "Mozilla/5.0" } } as RequestInit),
    );
    expect(res.status).toBe(204);
    expect(pulled).toBeLessThanOrEqual(Math.ceil(MAX_VISIT_BODY_BYTES / 1024) + 4);
  });
});
