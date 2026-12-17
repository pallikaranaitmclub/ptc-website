import { describe, expect, it } from "vitest";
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
});
