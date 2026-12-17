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

  it("says which emails a guest gets, which need the tick, and that each has a stop link", async () => {
    const t = await text();
    expect(t).toContain("which member invited you, if you came through their link");
    expect(t).toContain("If you give an email, we email you a welcome and a reminder the day before your visit.");
    expect(t).toContain(
      "If you tick \u201cEmail me about future meetings\u201d, we also send a thank-you after your visit and an invitation to come again a week later.",
    );
    expect(t).toContain("Every email has a link to stop them.");
  });
});
