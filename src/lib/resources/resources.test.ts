import { describe, expect, it } from "vitest";
import { parseResourceForm } from "@/lib/admin/validate";
import { cleanResourceUrl, groupResources, resourceKind } from "./resources";

const form = (v: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, x] of Object.entries(v)) fd.set(k, x);
  return fd;
};

describe("club resources", () => {
  it("takes only plain https links", () => {
    expect(cleanResourceUrl(" https://youtu.be/abc?si=1 ")).toBe("https://youtu.be/abc?si=1");
    for (const bad of ["", "http://example.com", "javascript:alert(1)", "example.com", "https://user:pw@example.com/", "https://localhost/", "https://", `https://example.com/${"a".repeat(1000)}`]) {
      expect(cleanResourceUrl(bad), bad).toBeNull();
    }
    expect(cleanResourceUrl("https://example.com/a b.pdf")).toBe("https://example.com/a%20b.pdf");
  });

  it("says what a link opens", () => {
    expect(resourceKind("https://www.youtube.com/watch?v=x")).toBe("Video, YouTube");
    expect(resourceKind("https://youtu.be/x")).toBe("Video, YouTube");
    expect(resourceKind("https://ccdn.toastmasters.org/a/8101E.PDF?x=1")).toBe("PDF, ccdn.toastmasters.org");
    expect(resourceKind("https://www.toastmasters.org/resources/x")).toBe("Web page, toastmasters.org");
    expect(resourceKind("https://notyoutube.com/x")).toBe("Web page, notyoutube.com");
  });

  it("groups in page order and leaves empty groups out", () => {
    const g = groupResources([
      { category: "contests" as const, id: 1 },
      { category: "speeches" as const, id: 2 },
      { category: "speeches" as const, id: 3 },
    ]);
    expect(g.map((x) => [x.value, x.items.map((i) => i.id)])).toEqual([
      ["speeches", [2, 3]],
      ["contests", [1]],
    ]);
  });

  it("checks the admin form", () => {
    const bad = parseResourceForm(form({ title: " ", url: "http://example.com", category: "nope", note: "x".repeat(301) }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.fieldErrors).sort()).toEqual(["category", "note", "title", "url"]);
    expect(parseResourceForm(form({ title: " A form ", url: "https://example.com/f.pdf", category: "evaluation", note: "", published: "on" }))).toEqual({
      ok: true,
      value: { title: "A form", url: "https://example.com/f.pdf", category: "evaluation", note: null, published: true },
    });
  });
});
