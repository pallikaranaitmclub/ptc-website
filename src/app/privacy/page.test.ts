import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PrivacyPage from "./page";

const text = async () =>
  renderToStaticMarkup(await PrivacyPage())
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&rsquo;/g, "'")
    .replace(/\s+/g, " ");

describe("privacy page", () => {
  it("lists visit counts in how long we keep things: 13 months", async () => {
    const html = renderToStaticMarkup(await PrivacyPage());
    const list = html.split('id="how-long"')[1].split("</ul>")[0];
    expect(list).toContain("<li>Visit counts: 13 months.</li>");
  });

  it("keeps the approved visit counts paragraph word for word", async () => {
    expect(await text()).toContain(
      "We count visits to this site to see which pages help guests. We record the page, the site that sent you, your device type and country. We do not use cookies and never store your IP address. Visit counts are kept for 13 months.",
    );
  });
});
