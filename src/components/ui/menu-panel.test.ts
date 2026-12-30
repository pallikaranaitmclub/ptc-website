import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AdminNav } from "@/components/admin/AdminNav";
import { MainNav } from "@/components/site/MainNav";
import { foldedMenuScrollClass } from "./menu-panel";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

/** The class of the panel that the menu button opens (its aria-controls). */
function panelClass(html: string): string {
  const id = /aria-controls="([^"]+)"/.exec(html)?.[1];
  const tag = [...html.matchAll(/<(?:div|ul)[^>]*>/g)].map((m) => m[0]).find((t) => t.includes(`id="${id}"`));
  return /class="([^"]*)"/.exec(tag ?? "")?.[1].replaceAll("&amp;", "&") ?? "";
}

// The behaviour itself is checked in a browser: e2e/admin-a11y.spec.ts and e2e/layout.spec.ts.
describe("a folded menu taller than the screen scrolls by itself", () => {
  it.each([
    ["admin", () => renderToStaticMarkup(createElement(AdminNav, { signOut: () => {} }))],
    ["public", () => renderToStaticMarkup(createElement(MainNav))],
  ])("the %s menu's panel carries the scroll classes", (_name, render) => {
    const classes = panelClass(render()).split(/\s+/);
    for (const c of foldedMenuScrollClass.split(" ")) expect(classes).toContain(c);
  });
});
