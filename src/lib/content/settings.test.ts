import { describe, expect, it } from "vitest";
import { siteSettings } from "@/content/seed";
import { SETTING_KEYS, phoneDigitsOf, settingsFromRows } from "./settings";

describe("settingsFromRows", () => {
  it("keeps the seed when the database has no public settings", () => {
    expect(settingsFromRows([], siteSettings)).toEqual(siteSettings);
  });

  it("uses each public row over the seed, key by key", () => {
    const s = settingsFromRows(
      [
        { key: "schedule.weekday", value: "Saturday" },
        { key: "venue.name", value: "Test Community Hall" },
        { key: "contact.name", value: "TM Test Person" },
        { key: "contact.phone", value: "+91 90000 00001" },
      ],
      siteSettings,
    );
    expect(s.schedule.weekday).toBe("Saturday");
    expect(s.venue.name).toBe("Test Community Hall");
    expect(s.venue.city).toBe(siteSettings.venue.city);
    expect(s.contact.name).toBe("TM Test Person");
    expect(s.contact.phoneDisplay).toBe("+91 90000 00001");
    expect(s.contact.phoneDigits).toBe("919000000001");
    // WhatsApp follows the contact phone unless a WhatsApp number is set
    expect(s.contact.whatsappDigits).toBe("919000000001");
  });

  it("uses a separate WhatsApp number when one is set", () => {
    const s = settingsFromRows(
      [
        { key: "contact.phone", value: "+91 90000 00001" },
        { key: "contact.whatsapp", value: "+91 90000 00002" },
      ],
      siteSettings,
    );
    expect(s.contact.phoneDigits).toBe("919000000001");
    expect(s.contact.whatsappDigits).toBe("919000000002");
  });

  it("ignores empty, non-text or unusable values and keeps the seed", () => {
    const s = settingsFromRows(
      [
        { key: "venue.name", value: "" },
        { key: "schedule.weekday", value: 42 },
        { key: "contact.phone", value: "call me" },
        { key: "unknown.key", value: "x" },
      ],
      siteSettings,
    );
    expect(s).toEqual(siteSettings);
  });

  it("reads social links only when they are https addresses", () => {
    const s = settingsFromRows(
      [
        { key: "social.facebook", value: "https://www.facebook.com/example" },
        { key: "social.instagram", value: "javascript:alert(1)" },
      ],
      siteSettings,
    );
    expect(s.social.facebook).toBe("https://www.facebook.com/example");
    expect(s.social.instagram).toBeNull();
  });

  it("reads the WhatsApp channel link from social.whatsapp_channel", () => {
    const s = settingsFromRows(
      [{ key: "social.whatsapp_channel", value: "https://whatsapp.com/channel/example" }],
      siteSettings,
    );
    expect(s.social.whatsappChannel).toBe("https://whatsapp.com/channel/example");
    expect(SETTING_KEYS.some((k) => k.key === "social.whatsapp_channel")).toBe(true);
  });

  it("documents every key with a label and keeps keys valid for the database", () => {
    for (const k of SETTING_KEYS) {
      expect(k.key).toMatch(/^[a-z0-9_.-]{1,64}$/);
      expect(k.label.length).toBeGreaterThan(0);
    }
    expect(new Set(SETTING_KEYS.map((k) => k.key)).size).toBe(SETTING_KEYS.length);
  });
});

describe("phoneDigitsOf", () => {
  it("accepts numbers with a country code and Indian 10 digit numbers", () => {
    expect(phoneDigitsOf("+91 91599 81834")).toBe("919159981834");
    expect(phoneDigitsOf("91599 81834")).toBe("919159981834");
    expect(phoneDigitsOf("+44 20 7946 0000")).toBe("442079460000");
  });
  it("refuses text that is not a phone number", () => {
    expect(phoneDigitsOf("hello")).toBeNull();
    expect(phoneDigitsOf("123")).toBeNull();
    expect(phoneDigitsOf("")).toBeNull();
  });
});

describe("settingsFromRows: the President's message", () => {
  const rows = (over: Record<string, unknown> = {}) =>
    Object.entries({ "president.message": "Welcome.\nSee you on Sunday.", "president.name": "Test President", "president.consent": true, ...over }).map(
      ([key, value]) => ({ key, value }),
    );

  it("is shown when the message, the name and consent are all there, with line breaks kept", () => {
    expect(settingsFromRows(rows(), siteSettings).president).toEqual({ message: "Welcome.\nSee you on Sunday.", name: "Test President" });
  });

  it("is hidden without consent, a message or a name", () => {
    for (const over of [{ "president.consent": false }, { "president.consent": "true" }, { "president.message": "" }, { "president.message": "   " }, { "president.name": "" }]) {
      expect(settingsFromRows(rows(over), siteSettings).president, JSON.stringify(over)).toBeNull();
    }
    // A row the door did not return (it is private while consent is off) counts as missing.
    expect(settingsFromRows(rows().filter((r) => r.key !== "president.message"), siteSettings).president).toBeNull();
  });

  it("is hidden when the stored text is longer than the form allows", () => {
    expect(settingsFromRows(rows({ "president.message": "m".repeat(801) }), siteSettings).president).toBeNull();
    expect(settingsFromRows(rows({ "president.name": "n".repeat(101) }), siteSettings).president).toBeNull();
  });

  it("is never in the built-in seed (no invented message)", () => {
    expect(siteSettings.president).toBeNull();
  });
});
