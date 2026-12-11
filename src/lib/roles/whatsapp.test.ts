import { describe, expect, it } from "vitest";
import { whatsappSendUrl } from "@/lib/links";
import { rolesCallText } from "./whatsapp";

const base = { meetingNumber: 105, when: "Sunday, 20 December 2026, 3:45 PM to 6:00 PM", pageUrl: "https://example.org/meetings/105" };

describe("rolesCallText", () => {
  it("lists the open roles by group with the meeting and the page link", () => {
    const text = rolesCallText({
      ...base,
      roles: [
        { role_name: "Timer", status: "open", display_name: null },
        { role_name: "Toastmaster of the Day", status: "booked", display_name: "Asha Example" },
        { role_name: "General Evaluator", status: "open", display_name: null },
        { role_name: "Prepared Speaker 2", status: "open", display_name: null },
        { role_name: "Listener", status: "open", display_name: null },
      ],
    });
    expect(text).toBe(
      [
        "🎤 *Roles open for Meeting #105*",
        "📅 Sunday, 20 December 2026, 3:45 PM to 6:00 PM",
        "",
        "*Key roles*",
        "• General Evaluator",
        "",
        "*Speakers*",
        "• Prepared Speaker 2",
        "",
        "*TAG and support*",
        "• Timer",
        "",
        "👉 Book your role in T360. Details: https://example.org/meetings/105",
      ].join("\n"),
    );
    expect(text).not.toContain("Asha");
    expect(text).not.toContain("Listener");
  });

  it("says all roles are booked when none is open", () => {
    const text = rolesCallText({ ...base, roles: [{ role_name: "Timer", status: "booked", display_name: null }] });
    expect(text).toBe(
      ["🎉 *All roles are booked for Meeting #105*", "📅 Sunday, 20 December 2026, 3:45 PM to 6:00 PM", "", "See the meeting: https://example.org/meetings/105"].join("\n"),
    );
  });

  it("keeps each role on one line even when T360 sends line breaks", () => {
    const text = rolesCallText({ ...base, roles: [{ role_name: "Prepared\nSpeaker 2", status: "open", display_name: null }] });
    expect(text.split("\n")).toContain("• Prepared Speaker 2");
  });
});

describe("whatsappSendUrl", () => {
  it("uses api.whatsapp.com so emojis survive, with the text encoded", () => {
    expect(whatsappSendUrl("🎤 Hi & bye")).toBe(`https://api.whatsapp.com/send?text=${encodeURIComponent("🎤 Hi & bye")}`);
  });
});
